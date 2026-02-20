import {
  IAiProviderAdapter,
  AiCompletionParams,
  AiCompletionResult,
  TenantContext,
  ISecretsAdapter
} from '../types';
import { logger } from '../../utils/logger';
import {
  mapToOpenRouterModel,
  detectProviderFromModel,
  getApiKeyName,
  AIProvider,
  getCheapestModel
} from './openrouter-models';

/**
 * Fallback event for tracking provider fallbacks
 */
export interface ProviderFallbackEvent {
  tenantId: string;
  originalProvider: string;
  originalModel: string;
  fallbackProvider: 'openrouter';
  fallbackModel: string;
  reason: 'missing_api_key' | 'api_error' | 'rate_limit' | 'model_unavailable';
  timestamp: Date;
  errorMessage?: string;
}

/**
 * Extended completion result with fallback metadata
 */
export interface FallbackAwareCompletionResult extends AiCompletionResult {
  /** Fallback metadata if fallback was used */
  fallback?: {
    wasUsed: boolean;
    originalProvider: string;
    originalModel: string;
    fallbackProvider: string;
    fallbackModel: string;
    reason: string;
  };
}

/**
 * Configuration for FallbackAwareProvider
 */
export interface FallbackConfig {
  /** Whether fallback is enabled (default: true) */
  enabled: boolean;
  /** Whether to retry the original provider before falling back (default: false) */
  retryOriginalFirst?: boolean;
  /** Number of retries before fallback (default: 0) */
  retryCount?: number;
  /** Callback when fallback is used */
  onFallback?: (event: ProviderFallbackEvent) => void;
  /** Custom fallback model override */
  fallbackModel?: string;
}

const DEFAULT_FALLBACK_CONFIG: FallbackConfig = {
  enabled: true,
  retryOriginalFirst: false,
  retryCount: 0
};

/**
 * FallbackAwareProvider - Wraps an AI provider with OpenRouter fallback support
 *
 * When the primary provider fails (missing API key, rate limit, etc.),
 * this wrapper automatically routes requests through OpenRouter using
 * an equivalent model.
 *
 * @example
 * ```typescript
 * const openaiProvider = new OpenAIAdapter(ctx);
 * const fallbackProvider = new FallbackAwareProvider(
 *   openaiProvider,
 *   tenantContext,
 *   { enabled: true, onFallback: (event) => console.log('Fallback used:', event) }
 * );
 *
 * // If OPENAI_API_KEY is missing, automatically uses OpenRouter
 * const result = await fallbackProvider.complete({ prompt: 'Hello', model: 'gpt-4o' });
 * ```
 */
export class FallbackAwareProvider implements IAiProviderAdapter {
  private primaryProvider: IAiProviderAdapter;
  private ctx: TenantContext;
  private config: FallbackConfig;
  private fallbackEvents: ProviderFallbackEvent[] = [];

  constructor(
    primaryProvider: IAiProviderAdapter,
    ctx: TenantContext,
    config: Partial<FallbackConfig> = {}
  ) {
    this.primaryProvider = primaryProvider;
    this.ctx = ctx;
    this.config = { ...DEFAULT_FALLBACK_CONFIG, ...config };

    logger.info('FallbackAwareProvider initialized', {
      tenantId: ctx.tenantId,
      primaryProvider: primaryProvider.getName(),
      fallbackEnabled: this.config.enabled
    });
  }

  getName(): string {
    return this.primaryProvider.getName();
  }

  getDefaultModel(): string {
    return this.primaryProvider.getDefaultModel();
  }

  /**
   * Get all fallback events that occurred
   */
  getFallbackEvents(): ProviderFallbackEvent[] {
    return [...this.fallbackEvents];
  }

  /**
   * Check if any fallback was used
   */
  wasFallbackUsed(): boolean {
    return this.fallbackEvents.length > 0;
  }

  /**
   * Get fallback summary for notifications
   */
  getFallbackSummary(): {
    totalRequests: number;
    fallbackCount: number;
    reasons: Record<string, number>;
  } {
    const reasons: Record<string, number> = {};
    for (const event of this.fallbackEvents) {
      reasons[event.reason] = (reasons[event.reason] || 0) + 1;
    }

    return {
      totalRequests: this.fallbackEvents.length,
      fallbackCount: this.fallbackEvents.length,
      reasons
    };
  }

  /**
   * Complete a prompt, with automatic fallback to OpenRouter if primary fails
   */
  async complete(params: AiCompletionParams): Promise<FallbackAwareCompletionResult> {
    const { model } = params;
    const providerName = this.primaryProvider.getName();

    // First, check if primary provider has API key
    const apiKeyName = getApiKeyName(providerName as AIProvider);
    const hasApiKey = await this.checkApiKeyExists(apiKeyName);

    // If primary has API key, try it first
    if (hasApiKey) {
      try {
        const result = await this.primaryProvider.complete(params);
        return result;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);

        // Check if error is retryable or should fallback
        if (this.shouldFallback(error)) {
          logger.warn('Primary provider failed, attempting fallback', {
            tenantId: this.ctx.tenantId,
            provider: providerName,
            model,
            error: errorMessage,
            fallbackEnabled: this.config.enabled
          });

          if (this.config.enabled) {
            return this.executeWithFallback(params, 'api_error', errorMessage);
          }
        }

        // Re-throw if not falling back
        throw error;
      }
    }

    // No API key for primary - use fallback if enabled
    if (this.config.enabled) {
      logger.info('Primary provider API key not found, using fallback', {
        tenantId: this.ctx.tenantId,
        provider: providerName,
        model,
        apiKeyChecked: apiKeyName
      });

      return this.executeWithFallback(params, 'missing_api_key');
    }

    // Fallback disabled - throw clear error
    throw new Error(
      `${apiKeyName} not found for tenant ${this.ctx.tenantId} and fallback is disabled. ` +
      `Configure ${apiKeyName} in tenant secrets or enable OpenRouter fallback.`
    );
  }

  /**
   * Execute using OpenRouter as fallback
   */
  private async executeWithFallback(
    params: AiCompletionParams,
    reason: ProviderFallbackEvent['reason'],
    errorMessage?: string
  ): Promise<FallbackAwareCompletionResult> {
    const originalProvider = this.primaryProvider.getName();
    const originalModel = params.model || this.primaryProvider.getDefaultModel();

    // Check if OpenRouter API key exists
    const openRouterKey = await this.ctx.secretsAdapter?.getSecret(
      this.ctx.tenantId,
      'OPENROUTER_API_KEY'
    );

    if (!openRouterKey) {
      throw new Error(
        `Cannot fallback to OpenRouter: OPENROUTER_API_KEY not found. ` +
        `Original provider (${originalProvider}) key was also missing. ` +
        `Please configure either ${getApiKeyName(originalProvider as AIProvider)} or OPENROUTER_API_KEY.`
      );
    }

    // Map the model to OpenRouter format
    const fallbackModel = this.config.fallbackModel ||
      mapToOpenRouterModel(originalModel, originalProvider as AIProvider);

    // Record the fallback event
    const fallbackEvent: ProviderFallbackEvent = {
      tenantId: this.ctx.tenantId,
      originalProvider,
      originalModel,
      fallbackProvider: 'openrouter',
      fallbackModel,
      reason,
      timestamp: new Date(),
      errorMessage
    };

    this.fallbackEvents.push(fallbackEvent);

    // Notify via callback
    if (this.config.onFallback) {
      try {
        this.config.onFallback(fallbackEvent);
      } catch (e) {
        logger.error('Error in fallback callback', { error: e });
      }
    }

    // Log the fallback
    logger.warn('Using OpenRouter fallback', {
      tenantId: this.ctx.tenantId,
      originalProvider,
      originalModel,
      fallbackModel,
      reason
    });

    // Execute via OpenRouter
    try {
      const result = await this.callOpenRouter(
        { ...params, model: fallbackModel },
        openRouterKey
      );

      // Add fallback metadata to result
      return {
        ...result,
        fallback: {
          wasUsed: true,
          originalProvider,
          originalModel,
          fallbackProvider: 'openrouter',
          fallbackModel,
          reason
        }
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logger.error('OpenRouter fallback also failed', {
        tenantId: this.ctx.tenantId,
        fallbackModel,
        error: errorMsg
      });

      throw new Error(
        `Fallback to OpenRouter failed: ${errorMsg}. ` +
        `Original error (${originalProvider}): ${errorMessage || 'API key missing'}`
      );
    }
  }

  /**
   * Make a direct call to OpenRouter API
   */
  private async callOpenRouter(
    params: AiCompletionParams,
    apiKey: string
  ): Promise<AiCompletionResult> {
    const {
      prompt,
      model,
      maxTokens = 1000,
      temperature = 0.7,
      options = {}
    } = params;

    // Format messages
    const messages = this.formatMessages(prompt, options.systemPrompt);

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://nextjs-engine.vercel.app',
        'X-Title': 'NextJS Engine (Fallback)'
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature,
        ...options.additionalParams
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`OpenRouter API error: ${response.status} ${response.statusText}. ${errorBody}`);
    }

    const data = await response.json();

    return {
      text: data.choices[0]?.message?.content || '',
      usage: data.usage ? {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens
      } : undefined,
      rawResponse: data
    };
  }

  /**
   * Format prompt into messages array
   */
  private formatMessages(
    prompt: string | Array<{ role: string; content: string }>,
    systemPrompt?: string
  ): Array<{ role: string; content: string }> {
    const messages: Array<{ role: string; content: string }> = [];

    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }

    if (typeof prompt === 'string') {
      messages.push({ role: 'user', content: prompt });
    } else {
      messages.push(...prompt);
    }

    return messages;
  }

  /**
   * Check if API key exists for this tenant
   */
  private async checkApiKeyExists(keyName: string): Promise<boolean> {
    if (!this.ctx.secretsAdapter) {
      return false;
    }

    const key = await this.ctx.secretsAdapter.getSecret(this.ctx.tenantId, keyName);
    return key !== null && key !== '';
  }

  /**
   * Determine if an error should trigger fallback
   */
  private shouldFallback(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return true;
    }

    const message = error.message.toLowerCase();

    // Authentication errors - fallback
    if (message.includes('api key') ||
      message.includes('unauthorized') ||
      message.includes('authentication') ||
      message.includes('401')) {
      return true;
    }

    // Rate limit errors - fallback
    if (message.includes('rate limit') ||
      message.includes('429') ||
      message.includes('quota')) {
      return true;
    }

    // Model unavailable - fallback
    if (message.includes('model') &&
      (message.includes('not found') ||
        message.includes('unavailable') ||
        message.includes('does not exist'))) {
      return true;
    }

    // Network/timeout errors - might be transient, don't fallback immediately
    if (message.includes('timeout') ||
      message.includes('network') ||
      message.includes('ECONNREFUSED')) {
      return false;
    }

    // Default: don't fallback for unknown errors
    return false;
  }

  /**
   * Validate completion parameters (delegates to primary)
   */
  validate?(params: AiCompletionParams): { valid: boolean; errors: string[] } {
    if ('validate' in this.primaryProvider && typeof this.primaryProvider.validate === 'function') {
      return (this.primaryProvider as any).validate(params);
    }
    return { valid: true, errors: [] };
  }
}

/**
 * Create a fallback-aware wrapper for any provider
 */
export function withOpenRouterFallback(
  provider: IAiProviderAdapter,
  ctx: TenantContext,
  config?: Partial<FallbackConfig>
): FallbackAwareProvider {
  return new FallbackAwareProvider(provider, ctx, config);
}

/**
 * Wrap all providers in a registry with fallback support
 */
export function wrapRegistryWithFallback(
  providers: Map<string, IAiProviderAdapter>,
  ctx: TenantContext,
  config?: Partial<FallbackConfig>
): Map<string, IAiProviderAdapter> {
  const wrapped = new Map<string, IAiProviderAdapter>();

  for (const [id, provider] of providers) {
    // Don't wrap OpenRouter itself
    if (id === 'openrouter') {
      wrapped.set(id, provider);
    } else {
      wrapped.set(id, new FallbackAwareProvider(provider, ctx, config));
    }
  }

  return wrapped;
}

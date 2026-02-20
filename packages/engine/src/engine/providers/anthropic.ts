import { IAiProviderAdapter, AiCompletionParams, AiCompletionResult, TenantContext } from '../types';
import { logger } from '../../utils/logger';

/**
 * Anthropic (Claude) provider adapter
 * Implements AI completion using Anthropic's API with tenant-aware secret management
 * 
 * @example
 * ```typescript
 * const adapter = new AnthropicAdapter(tenantContext);
 * const result = await adapter.complete({
 *   prompt: 'Write a haiku',
 *   model: 'claude-3-opus-20240229',
 *   maxTokens: 100
 * });
 * ```
 */
export class AnthropicAdapter implements IAiProviderAdapter {
  private ctx: TenantContext;
  private apiEndpoint: string;
  private apiVersion: string;
  
  /**
   * Creates a new Anthropic adapter
   * @param ctx - Tenant context for secret access
   * @param options - Optional configuration
   */
  constructor(
    ctx: TenantContext,
    options?: {
      apiEndpoint?: string;
      apiVersion?: string;
    }
  ) {
    this.ctx = ctx;
    this.apiEndpoint = options?.apiEndpoint || 'https://api.anthropic.com/v1';
    this.apiVersion = options?.apiVersion || '2023-06-01';
  }
  
  /**
   * Gets the provider name
   */
  getName(): string {
    return 'anthropic';
  }

  /**
   * Gets the default model for the provider
   */
  getDefaultModel(): string {
    return 'claude-3-haiku-20240307';
  }
  
  /**
   * Performs an AI completion request using Anthropic's API
   * 
   * @param params - Completion parameters
   * @returns Promise resolving to completion result
   */
  async complete(params: AiCompletionParams): Promise<AiCompletionResult> {
    const {
      prompt,
      model,
      maxTokens = 1000,
      temperature = 0.7,
      options = {}
    } = params;
    
    // Get API key from tenant's secrets
    const apiKey = await this.ctx.secretsAdapter?.getSecret(this.ctx.tenantId, 'ANTHROPIC_API_KEY');
    
    if (!apiKey) {
      throw new Error(
        `Anthropic API key not found for tenant: ${this.ctx.tenantId}. ` +
        'Configure ANTHROPIC_API_KEY in tenant secrets.'
      );
    }
    
    // Convert prompt to messages format
    const messages = this.formatMessages(prompt);
    
    logger.debug('Calling Anthropic API', {
      tenantId: this.ctx.tenantId,
      model,
      messageCount: messages.length,
      maxTokens
    });
    
    try {
      const response = await fetch(`${this.apiEndpoint}/messages`, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
          'anthropic-version': this.apiVersion
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: options.systemPrompt,
          messages,
          ...options.additionalParams
        }),
      });
      
      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(
          `Anthropic API error: ${response.status} ${response.statusText}. ${errorBody}`
        );
      }
      
      const data = await response.json();
      
      const result: AiCompletionResult = {
        text: data.content[0]?.text || '',
        usage: data.usage ? {
          promptTokens: data.usage.input_tokens,
          completionTokens: data.usage.output_tokens,
          totalTokens: data.usage.input_tokens + data.usage.output_tokens
        } : undefined,
        rawResponse: data
      };
      
      logger.debug('Anthropic API call successful', {
        tenantId: this.ctx.tenantId,
        model,
        tokensUsed: result.usage?.totalTokens || 0
      });
      
      return result;
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Anthropic API call failed', {
        tenantId: this.ctx.tenantId,
        model,
        error: errorMessage
      });
      throw error;
    }
  }
  
  /**
   * Formats prompt into Anthropic messages format
   * @private
   */
  private formatMessages(
    prompt: string | Array<{ role: string; content: string }>
  ): Array<{ role: string; content: string }> {
    // Handle prompt format
    if (typeof prompt === 'string') {
      return [{ role: 'user', content: prompt }];
    }
    
    // Filter out system messages as they should be in the system parameter
    return prompt.filter(msg => msg.role !== 'system');
  }
  
  /**
   * Validates the completion parameters for Anthropic
   * @param params - Parameters to validate
   * @returns Validation result
   */
  validate(params: AiCompletionParams): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    
    if (!params.prompt) {
      errors.push('Prompt is required');
    }
    
    if (!params.model) {
      errors.push('Model is required');
    }
    
    if (params.maxTokens && (params.maxTokens < 1 || params.maxTokens > 200000)) {
      errors.push('Max tokens must be between 1 and 200000');
    }
    
    if (params.temperature !== undefined && (params.temperature < 0 || params.temperature > 1)) {
      errors.push('Temperature must be between 0 and 1');
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }
}

/**
 * Creates a default Anthropic adapter
 */
export function createAnthropicAdapter(ctx: TenantContext): AnthropicAdapter {
  return new AnthropicAdapter(ctx);
}

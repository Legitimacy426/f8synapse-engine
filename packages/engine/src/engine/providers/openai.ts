import { IAiProviderAdapter, AiCompletionParams, AiCompletionResult, TenantContext } from '../types';
import { logger } from '../../utils/logger';

/**
 * OpenAI provider adapter
 * Implements AI completion using OpenAI's API with tenant-aware secret management
 * 
 * @example
 * ```typescript
 * const adapter = new OpenAIAdapter(tenantContext);
 * const result = await adapter.complete({
 *   prompt: 'Write a haiku',
 *   model: 'gpt-4',
 *   maxTokens: 100
 * });
 * ```
 */
export class OpenAIAdapter implements IAiProviderAdapter {
  private ctx: TenantContext;
  private apiEndpoint: string;
  
  /**
   * Creates a new OpenAI adapter
   * @param ctx - Tenant context for secret access
   * @param apiEndpoint - Optional custom API endpoint (for Azure OpenAI, etc.)
   */
  constructor(ctx: TenantContext, apiEndpoint?: string) {
    this.ctx = ctx;
    this.apiEndpoint = apiEndpoint || 'https://api.openai.com/v1';
  }
  
  /**
   * Gets the provider name
   */
  getName(): string {
    return 'openai';
  }

  /**
   * Gets the default model for the provider
   */
  getDefaultModel(): string {
    return 'gpt-4o-mini';
  }
  
  /**
   * Performs an AI completion request using OpenAI's API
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
    const apiKey = await this.ctx.secretsAdapter?.getSecret(this.ctx.tenantId, 'OPENAI_API_KEY');
    
    if (!apiKey) {
      throw new Error(
        `OpenAI API key not found for tenant: ${this.ctx.tenantId}. ` +
        'Configure OPENAI_API_KEY in tenant secrets.'
      );
    }
    
    // Convert prompt to messages format
    const messages = this.formatMessages(prompt, options.systemPrompt);
    
    logger.debug('Calling OpenAI API', {
      tenantId: this.ctx.tenantId,
      model,
      messageCount: messages.length,
      maxTokens
    });
    
    try {
      const response = await fetch(`${this.apiEndpoint}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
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
        throw new Error(
          `OpenAI API error: ${response.status} ${response.statusText}. ${errorBody}`
        );
      }
      
      const data = await response.json();
      
      const result: AiCompletionResult = {
        text: data.choices[0]?.message?.content || '',
        usage: data.usage ? {
          promptTokens: data.usage.prompt_tokens,
          completionTokens: data.usage.completion_tokens,
          totalTokens: data.usage.total_tokens
        } : undefined,
        rawResponse: data
      };
      
      logger.debug('OpenAI API call successful', {
        tenantId: this.ctx.tenantId,
        model,
        tokensUsed: result.usage?.totalTokens || 0
      });
      
      return result;
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('OpenAI API call failed', {
        tenantId: this.ctx.tenantId,
        model,
        error: errorMessage
      });
      throw error;
    }
  }
  
  /**
   * Formats prompt into OpenAI messages format
   * @private
   */
  private formatMessages(
    prompt: string | Array<{ role: string; content: string }>,
    systemPrompt?: string
  ): Array<{ role: string; content: string }> {
    const messages: Array<{ role: string; content: string }> = [];
    
    // Add system prompt if provided
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    
    // Handle prompt format
    if (typeof prompt === 'string') {
      messages.push({ role: 'user', content: prompt });
    } else {
      messages.push(...prompt);
    }
    
    return messages;
  }
  
  /**
   * Validates the completion parameters for OpenAI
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
    
    if (params.maxTokens && (params.maxTokens < 1 || params.maxTokens > 128000)) {
      errors.push('Max tokens must be between 1 and 128000');
    }
    
    if (params.temperature !== undefined && (params.temperature < 0 || params.temperature > 2)) {
      errors.push('Temperature must be between 0 and 2');
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }
}

/**
 * Creates a default OpenAI adapter with commonly used models
 */
export function createOpenAIAdapter(ctx: TenantContext): OpenAIAdapter {
  return new OpenAIAdapter(ctx);
}

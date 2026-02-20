import { IAiProviderAdapter, AiCompletionParams, AiCompletionResult, TenantContext } from '../types';
import { logger } from '../../utils/logger';

/**
 * Google Gemini provider adapter
 * Implements AI completion using Google's Gemini API with tenant-aware secret management
 * 
 * @example
 * ```typescript
 * const adapter = new GeminiAdapter(tenantContext);
 * const result = await adapter.complete({
 *   prompt: 'Write a haiku',
 *   model: 'gemini-1.5-flash',
 *   maxTokens: 100
 * });
 * ```
 */
export class GeminiAdapter implements IAiProviderAdapter {
  private ctx: TenantContext;
  private apiEndpoint: string;
  
  /**
   * Creates a new Gemini adapter
   * @param ctx - Tenant context for secret access
   * @param apiEndpoint - Optional custom API endpoint
   */
  constructor(ctx: TenantContext, apiEndpoint?: string) {
    this.ctx = ctx;
    this.apiEndpoint = apiEndpoint || 'https://generativelanguage.googleapis.com/v1beta';
  }
  
  /**
   * Gets the provider name
   */
  getName(): string {
    return 'gemini';
  }

  /**
   * Gets the default model for the provider
   */
  getDefaultModel(): string {
    return 'gemini-1.5-flash';
  }
  
  /**
   * Performs an AI completion request using Gemini's API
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
    const apiKey = await this.ctx.secretsAdapter?.getSecret(this.ctx.tenantId, 'GEMINI_API_KEY');
    
    if (!apiKey) {
      throw new Error(
        `Gemini API key not found for tenant: ${this.ctx.tenantId}. ` +
        'Configure GEMINI_API_KEY in tenant secrets.'
      );
    }
    
    // Format prompt for Gemini
    const formattedPrompt = this.formatPrompt(prompt, options.systemPrompt);
    
    logger.debug('Calling Gemini API', {
      tenantId: this.ctx.tenantId,
      model,
      maxTokens
    });
    
    try {
      const response = await fetch(
        `${this.apiEndpoint}/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            contents: [{
              parts: [{ text: formattedPrompt }]
            }],
            generationConfig: {
              maxOutputTokens: maxTokens,
              temperature,
              ...options.additionalParams
            }
          }),
        }
      );
      
      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(
          `Gemini API error: ${response.status} ${response.statusText}. ${errorBody}`
        );
      }
      
      const data = await response.json();
      
      // Extract text from response
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      
      const result: AiCompletionResult = {
        text,
        usage: data.usageMetadata ? {
          promptTokens: data.usageMetadata.promptTokenCount || 0,
          completionTokens: data.usageMetadata.candidatesTokenCount || 0,
          totalTokens: data.usageMetadata.totalTokenCount || 0
        } : undefined,
        rawResponse: data
      };
      
      logger.debug('Gemini API call successful', {
        tenantId: this.ctx.tenantId,
        model,
        tokensUsed: result.usage?.totalTokens || 0
      });
      
      return result;
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Gemini API call failed', {
        tenantId: this.ctx.tenantId,
        model,
        error: errorMessage
      });
      throw error;
    }
  }
  
  /**
   * Formats prompt for Gemini API
   * Gemini uses a simpler text-based format
   * @private
   */
  private formatPrompt(
    prompt: string | Array<{ role: string; content: string }>,
    systemPrompt?: string
  ): string {
    let fullPrompt = '';
    
    // Add system prompt if provided
    if (systemPrompt) {
      fullPrompt = `${systemPrompt}\n\n`;
    }
    
    // Handle prompt format
    if (typeof prompt === 'string') {
      fullPrompt += prompt;
    } else {
      // Convert message array to single text
      fullPrompt += prompt
        .map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`)
        .join('\n\n');
    }
    
    return fullPrompt;
  }
  
  /**
   * Validates the completion parameters for Gemini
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
    
    if (params.maxTokens && (params.maxTokens < 1 || params.maxTokens > 8192)) {
      errors.push('Max tokens must be between 1 and 8192');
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
 * Creates a default Gemini adapter
 */
export function createGeminiAdapter(ctx: TenantContext): GeminiAdapter {
  return new GeminiAdapter(ctx);
}

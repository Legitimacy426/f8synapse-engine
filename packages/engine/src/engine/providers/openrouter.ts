import { IAiProviderAdapter, AiCompletionParams, AiCompletionResult, TenantContext } from '../types';
import { logger } from '../../utils/logger';
import { OpenAIAdapter } from './openai';

/**
 * OpenRouter provider adapter
 * Extends OpenAI adapter but points to OpenRouter API
 */
export class OpenRouterAdapter extends OpenAIAdapter {
  
  constructor(ctx: TenantContext) {
    super(ctx, 'https://openrouter.ai/api/v1');
  }
  
  getName(): string {
    return 'openrouter';
  }

  getDefaultModel(): string {
    return 'openai/gpt-3.5-turbo';
  }
  
  async complete(params: AiCompletionParams): Promise<AiCompletionResult> {
    const {
      prompt,
      model,
      maxTokens = 1000,
      temperature = 0.7,
      options = {}
    } = params;
    
    // Get API key from tenant's secrets
    const apiKey = await (this as any).ctx.secretsAdapter?.getSecret((this as any).ctx.tenantId, 'OPENROUTER_API_KEY');
    
    if (!apiKey) {
      throw new Error(
        `OpenRouter API key not found for tenant: ${(this as any).ctx.tenantId}. ` +
        'Configure OPENROUTER_API_KEY in tenant secrets.'
      );
    }
    
    // Convert prompt to messages format
    // Access private method by casting to any (or make protected in OpenAIAdapter)
    const messages = (this as any).formatMessages(prompt, options.systemPrompt);
    
    logger.debug('Calling OpenRouter API', {
      tenantId: (this as any).ctx.tenantId,
      model,
      messageCount: messages.length,
      maxTokens
    });
    
    try {
      const response = await fetch(`${(this as any).apiEndpoint}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://nextjs-engine.vercel.app',
          'X-Title': 'NextJS Engine'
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
          `OpenRouter API error: ${response.status} ${response.statusText}. ${errorBody}`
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
      
      return result;
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('OpenRouter API call failed', {
        tenantId: (this as any).ctx.tenantId,
        model,
        error: errorMessage
      });
      throw error;
    }
  }
}

export function createOpenRouterAdapter(ctx: TenantContext): OpenRouterAdapter {
  return new OpenRouterAdapter(ctx);
}

import { BaseNode, NodeContext, NodeResult, TenantContext, logger } from '@f8synapse/engine';

export interface AiCompletionConfig {
  provider: 'openai' | 'anthropic' | 'gemini' | 'openrouter';
  model?: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  systemPrompt?: string;
}

export class AiCompletionNode implements BaseNode {
  type = 'ai_completion';

  async execute(
    config: Record<string, any>,
    _context: NodeContext,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    // Rate limit enforcement — check before any provider call
    const maxPerMinute = tenantContext?.rateLimits?.aiRequestsPerMinute;
    if (maxPerMinute != null && isFinite(maxPerMinute)) {
      const rlm = tenantContext!.engine?.getRateLimitManager();
      if (rlm && !rlm.checkLimit(tenantContext!.tenantId, maxPerMinute)) {
        return {
          success: false,
          error: `Rate limit exceeded: max ${maxPerMinute} AI requests per minute for tenant ${tenantContext!.tenantId}`,
        };
      }
    }

    const {
      provider,
      prompt,
      maxTokens = 1000,
      temperature = 0.7,
      systemPrompt,
    } = config as AiCompletionConfig;

    try {
      if (!tenantContext || !tenantContext.providers) {
        throw new Error('Tenant context with a provider registry is required for AI completion.');
      }

      const providerAdapter = tenantContext.providers.getAiProvider(provider);
      const model = config.model || providerAdapter.getDefaultModel();

      logger.info(`Executing AI completion with ${provider} (${model})`, {
        tenantId: tenantContext?.tenantId,
      });

      const result = await providerAdapter.complete({
        prompt,
        model,
        maxTokens,
        temperature,
        options: { systemPrompt },
      });

      logger.info(`AI completion successful: ${result.usage?.totalTokens || 0} tokens used`, {
        tenantId: tenantContext.tenantId,
        provider: providerAdapter.getName(),
      });

      return {
        success: true,
        data: {
          content: result.text,
          usage: {
            prompt_tokens: result.usage?.promptTokens,
            completion_tokens: result.usage?.completionTokens,
            total_tokens: result.usage?.totalTokens,
          },
          model: model,
          provider: provider,
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`AI completion failed: ${errorMessage}`, { tenantId: tenantContext?.tenantId });
      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  validate(config: AiCompletionConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!config.provider) {
      errors.push('Provider is required');
    }
    if (!['openai', 'anthropic', 'gemini', 'openrouter'].includes(config.provider)) {
      errors.push('Provider must be one of: openai, anthropic, gemini, openrouter');
    }
    if (!config.prompt) {
      errors.push('Prompt is required');
    }
    return { valid: errors.length === 0, errors };
  }

}

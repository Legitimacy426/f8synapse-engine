import { BaseNode, NodeContext, NodeResult, TenantContext, logger, mapToOpenRouterModel, AIProvider } from '@f8synapse/engine';
import * as z from 'zod';

// Modern LangChain imports
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

// Zod Schema for validation
const LlmConfigSchema = z.object({
    provider: z.enum(['openai', 'anthropic', 'gemini', 'openrouter']),
    model: z.string().optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().positive().optional(),
    timeout: z.number().positive().optional(),
    message: z.string().min(1, 'Message cannot be empty'),
    systemPrompt: z.string().optional(),
    stream: z.boolean().optional(),
    responseFormat: z.object({
        type: z.literal('object'),
        properties: z.record(z.string(), z.any()),
        required: z.array(z.string()).optional(),
    }).optional(),
    // Allow disabling fallback for testing
    disableFallback: z.boolean().optional(),
});

type LlmConfig = z.infer<typeof LlmConfigSchema>;

/**
 * Fallback metadata included in result when OpenRouter fallback is used
 */
interface FallbackInfo {
    wasUsed: boolean;
    originalProvider: string;
    originalModel: string;
    fallbackProvider: string;
    fallbackModel: string;
    reason: string;
}

/**
 * Get OpenRouter HTTP-Referer header from tenant context metadata.
 * Returns an empty object if no referer is configured — OpenRouter does not require this header.
 */
function getOpenRouterHeaders(tenantContext?: TenantContext): Record<string, string> {
    const appUrl =
        tenantContext?.metadata?.properties?.appUrl ||
        tenantContext?.metadata?.properties?.httpReferer;

    if (appUrl) {
        return { 'HTTP-Referer': appUrl as string };
    }

    return {};
}

/**
 * LlmNode - Simple LLM text completion with OpenRouter fallback
 *
 * Extracted from LangChainNode for better developer experience.
 * Supports simple text generation with optional structured output.
 *
 * FALLBACK SUPPORT:
 * When the primary provider's API key is missing, automatically falls back
 * to OpenRouter if OPENROUTER_API_KEY is available. The result includes
 * fallback metadata when this occurs.
 */
export class LlmNode implements BaseNode {
    type = 'llm';

    async execute(
        config: Record<string, any>,
        context: NodeContext,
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

        // 1. Validate Configuration
        const validation = LlmConfigSchema.safeParse(config);
        if (!validation.success) {
            return {
                success: false,
                error: `Invalid configuration: ${validation.error.message}`,
            };
        }
        const safeConfig = validation.data;

        try {
            logger.info(`Executing LLM completion with ${safeConfig.provider}`);

            // 2. Initialize Model (with potential fallback)
            let { model, fallbackInfo } = await this.initializeModelWithFallback(safeConfig, tenantContext);
            if (!model) {
                throw new Error('Failed to initialize model');
            }

            // Log fallback if it was used
            if (fallbackInfo?.wasUsed) {
                logger.warn('LlmNode using OpenRouter fallback', {
                    tenantId: tenantContext?.tenantId,
                    originalProvider: fallbackInfo.originalProvider,
                    originalModel: fallbackInfo.originalModel,
                    fallbackModel: fallbackInfo.fallbackModel,
                    reason: fallbackInfo.reason
                });
            }

            let result;
            let actualProvider = fallbackInfo?.wasUsed ? 'openrouter' : safeConfig.provider;
            let actualModel = fallbackInfo?.wasUsed
                ? fallbackInfo.fallbackModel
                : (safeConfig.model || this.getDefaultModel(safeConfig.provider));

            // 3. Execute based on whether structured output is requested
            // Wrap in try-catch for runtime fallback (rate limits, etc.)
            try {
                if (safeConfig.responseFormat) {
                    // Structured output mode
                    const zodSchema = z.object(this.convertToZodSchema(safeConfig.responseFormat.properties));
                    const structuredModel = model.withStructuredOutput(zodSchema);

                    const structuredRes = await structuredModel.invoke([
                        ...(safeConfig.systemPrompt ? [new SystemMessage(safeConfig.systemPrompt)] : []),
                        new HumanMessage(safeConfig.message)
                    ]);

                    result = {
                        output: structuredRes,
                        type: 'structured',
                        model: actualModel,
                        provider: actualProvider,
                        requestedProvider: safeConfig.provider,
                        requestedModel: safeConfig.model || this.getDefaultModel(safeConfig.provider),
                        executedAt: new Date().toISOString(),
                        ...(fallbackInfo?.wasUsed && { fallback: fallbackInfo })
                    };
                } else {
                    // Simple text completion
                    const response = await model.invoke([
                        ...(safeConfig.systemPrompt ? [new SystemMessage(safeConfig.systemPrompt)] : []),
                        new HumanMessage(safeConfig.message)
                    ]);

                    result = {
                        output: response.content,
                        type: 'text',
                        model: actualModel,
                        provider: actualProvider,
                        requestedProvider: safeConfig.provider,
                        requestedModel: safeConfig.model || this.getDefaultModel(safeConfig.provider),
                        executedAt: new Date().toISOString(),
                        ...(fallbackInfo?.wasUsed && { fallback: fallbackInfo })
                    };
                }
            } catch (invokeError) {
                // Check if this is a retriable error that should trigger fallback
                if (!fallbackInfo?.wasUsed && !safeConfig.disableFallback && this.shouldFallbackOnError(invokeError)) {
                    const errorMessage = invokeError instanceof Error ? invokeError.message : String(invokeError);
                    logger.warn('Primary provider failed during execution, attempting OpenRouter fallback', {
                        tenantId: tenantContext?.tenantId,
                        provider: safeConfig.provider,
                        error: errorMessage
                    });

                    // Try to initialize OpenRouter fallback
                    const fallbackResult = await this.tryRuntimeFallback(safeConfig, tenantContext, invokeError);
                    if (fallbackResult) {
                        model = fallbackResult.model;
                        fallbackInfo = fallbackResult.fallbackInfo;
                        actualProvider = 'openrouter';
                        actualModel = fallbackInfo.fallbackModel;

                        // Retry with fallback model
                        if (safeConfig.responseFormat) {
                            const zodSchema = z.object(this.convertToZodSchema(safeConfig.responseFormat.properties));
                            const structuredModel = model.withStructuredOutput(zodSchema);
                            const structuredRes = await structuredModel.invoke([
                                ...(safeConfig.systemPrompt ? [new SystemMessage(safeConfig.systemPrompt)] : []),
                                new HumanMessage(safeConfig.message)
                            ]);
                            result = {
                                output: structuredRes,
                                type: 'structured',
                                model: actualModel,
                                provider: actualProvider,
                                requestedProvider: safeConfig.provider,
                                requestedModel: safeConfig.model || this.getDefaultModel(safeConfig.provider),
                                executedAt: new Date().toISOString(),
                                fallback: fallbackInfo
                            };
                        } else {
                            const response = await model.invoke([
                                ...(safeConfig.systemPrompt ? [new SystemMessage(safeConfig.systemPrompt)] : []),
                                new HumanMessage(safeConfig.message)
                            ]);
                            result = {
                                output: response.content,
                                type: 'text',
                                model: actualModel,
                                provider: actualProvider,
                                requestedProvider: safeConfig.provider,
                                requestedModel: safeConfig.model || this.getDefaultModel(safeConfig.provider),
                                executedAt: new Date().toISOString(),
                                fallback: fallbackInfo
                            };
                        }
                    } else {
                        // Fallback not available, re-throw original error
                        throw invokeError;
                    }
                } else {
                    // Not a fallback-eligible error or fallback already used
                    throw invokeError;
                }
            }

            logger.info(`LLM completion successful`, {
                provider: actualProvider,
                fallbackUsed: fallbackInfo?.wasUsed || false
            });

            return {
                success: true,
                data: result,
            };

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logger.error(`LLM execution failed: ${errorMessage}`);

            return {
                success: false,
                error: errorMessage,
            };
        }
    }

    validate(config: Record<string, any>): { valid: boolean; errors: string[] } {
        const result = LlmConfigSchema.safeParse(config);
        if (!result.success) {
            return {
                valid: false,
                errors: result.error.issues.map((e: z.ZodIssue) => `${e.path.join('.')}: ${e.message}`),
            };
        }

        return { valid: true, errors: [] };
    }

    /**
     * Initialize model with automatic OpenRouter fallback support
     */
    private async initializeModelWithFallback(
        config: LlmConfig,
        tenantContext?: TenantContext
    ): Promise<{ model: any; fallbackInfo: FallbackInfo | null }> {
        const { provider, model, temperature = 0.7, maxTokens = 1000, timeout = 180000, disableFallback } = config;

        if (!tenantContext?.secretsAdapter) {
            throw new Error('Tenant context with secrets adapter is required for model initialization');
        }

        const tenantId = tenantContext.tenantId;
        const requestedModel = model || this.getDefaultModel(provider);

        // Try to get the primary provider's API key
        const apiKeyName = this.getApiKeyName(provider);
        const primaryApiKey = await tenantContext.secretsAdapter.getSecret(apiKeyName);

        // If we have the primary key, use it
        if (primaryApiKey) {
            const initializedModel = await this.createProviderModel(
                provider,
                requestedModel,
                primaryApiKey,
                { temperature, maxTokens, timeout },
                tenantContext
            );

            if (initializedModel) {
                return { model: initializedModel, fallbackInfo: null };
            }
        }

        // Primary key not found - try OpenRouter fallback
        if (!disableFallback && provider !== 'openrouter') {
            const openRouterKey = await tenantContext.secretsAdapter.getSecret('OPENROUTER_API_KEY');

            if (openRouterKey) {
                // Map model to OpenRouter format
                const openRouterModel = mapToOpenRouterModel(requestedModel, provider as AIProvider);

                logger.info('Falling back to OpenRouter', {
                    tenantId,
                    originalProvider: provider,
                    originalModel: requestedModel,
                    openRouterModel
                });

                // Use ChatOpenAI with OpenRouter endpoint (OpenRouter is OpenAI-compatible)
                const fallbackModel = new ChatOpenAI({
                    model: openRouterModel,
                    temperature,
                    maxTokens,
                    timeout,
                    apiKey: openRouterKey,
                    configuration: {
                        baseURL: 'https://openrouter.ai/api/v1',
                        defaultHeaders: {
                            ...getOpenRouterHeaders(tenantContext),
                            'X-Title': 'f8synapse Engine (LlmNode Fallback)'
                        }
                    }
                });

                return {
                    model: fallbackModel,
                    fallbackInfo: {
                        wasUsed: true,
                        originalProvider: provider,
                        originalModel: requestedModel,
                        fallbackProvider: 'openrouter',
                        fallbackModel: openRouterModel,
                        reason: `${apiKeyName} not found`
                    }
                };
            }
        }

        // No fallback available - throw helpful error
        throw new Error(
            `${apiKeyName} not found for tenant ${tenantId}. ` +
            (disableFallback
                ? 'Fallback is disabled.'
                : 'OPENROUTER_API_KEY also not available for fallback. ' +
                'Configure either key to enable AI features.')
        );
    }

    /**
     * Create a provider-specific model instance
     */
    private async createProviderModel(
        provider: string,
        model: string,
        apiKey: string,
        options: { temperature: number; maxTokens: number; timeout: number },
        tenantContext?: TenantContext
    ): Promise<any> {
        const { temperature, maxTokens, timeout } = options;

        try {
            switch (provider) {
                case 'openai':
                    return new ChatOpenAI({
                        model,
                        temperature,
                        maxTokens,
                        timeout,
                        apiKey,
                    });

                case 'anthropic':
                    return new ChatAnthropic({
                        model,
                        temperature,
                        maxTokens,
                        apiKey,
                    });

                case 'gemini':
                    return new ChatGoogleGenerativeAI({
                        model,
                        temperature,
                        maxOutputTokens: maxTokens,
                        apiKey,
                    });

                case 'openrouter':
                    return new ChatOpenAI({
                        model,
                        temperature,
                        maxTokens,
                        timeout,
                        apiKey,
                        configuration: {
                            baseURL: 'https://openrouter.ai/api/v1',
                            defaultHeaders: {
                                ...getOpenRouterHeaders(tenantContext),
                                'X-Title': 'f8synapse Engine'
                            }
                        }
                    });

                default:
                    logger.error(`Unsupported provider: ${provider}`);
                    return null;
            }
        } catch (error) {
            logger.error(`Failed to create ${provider} model: ${error}`);
            return null;
        }
    }

    /**
     * Get the API key environment variable name for a provider
     */
    private getApiKeyName(provider: string): string {
        const keyNames: Record<string, string> = {
            openai: 'OPENAI_API_KEY',
            anthropic: 'ANTHROPIC_API_KEY',
            gemini: 'GEMINI_API_KEY',
            openrouter: 'OPENROUTER_API_KEY',
        };
        return keyNames[provider] || `${provider.toUpperCase()}_API_KEY`;
    }

    private getDefaultModel(provider: string): string {
        const models: Record<string, string> = {
            openai: 'gpt-4o-mini',
            anthropic: 'claude-3-haiku-20240307',
            gemini: 'gemini-1.5-flash',
            openrouter: 'openai/gpt-4o-mini',
        };
        return models[provider] || 'gpt-4o-mini';
    }

    /**
     * Determine if an error should trigger runtime fallback to OpenRouter
     */
    private shouldFallbackOnError(error: unknown): boolean {
        if (!(error instanceof Error)) {
            return false;
        }

        const message = error.message.toLowerCase();

        // Rate limit errors - definitely fallback
        if (message.includes('429') ||
            message.includes('rate limit') ||
            message.includes('rate_limit') ||
            message.includes('quota') ||
            message.includes('exceeded')) {
            return true;
        }

        // Authentication errors - fallback (key might be invalid)
        if (message.includes('401') ||
            message.includes('403') ||
            message.includes('unauthorized') ||
            message.includes('invalid api key') ||
            message.includes('invalid_api_key')) {
            return true;
        }

        // Service unavailable - fallback
        if (message.includes('503') ||
            message.includes('502') ||
            message.includes('service unavailable') ||
            message.includes('overloaded')) {
            return true;
        }

        // Model not found - fallback
        if (message.includes('model') &&
            (message.includes('not found') ||
             message.includes('does not exist') ||
             message.includes('not available'))) {
            return true;
        }

        return false;
    }

    /**
     * Try to create an OpenRouter fallback model after a runtime error
     */
    private async tryRuntimeFallback(
        config: LlmConfig,
        tenantContext: TenantContext | undefined,
        originalError: unknown
    ): Promise<{ model: any; fallbackInfo: FallbackInfo } | null> {
        if (!tenantContext?.secretsAdapter) {
            return null;
        }

        const tenantId = tenantContext.tenantId;
        const requestedModel = config.model || this.getDefaultModel(config.provider);

        // Check if OpenRouter key is available
        const openRouterKey = await tenantContext.secretsAdapter.getSecret('OPENROUTER_API_KEY');
        if (!openRouterKey) {
            logger.debug('OpenRouter fallback not available - no API key', { tenantId });
            return null;
        }

        // Map model to OpenRouter format
        const openRouterModel = mapToOpenRouterModel(requestedModel, config.provider as AIProvider);

        // Determine the reason for fallback
        const errorMessage = originalError instanceof Error ? originalError.message : String(originalError);
        let reason = 'Runtime error';
        if (errorMessage.toLowerCase().includes('429') || errorMessage.toLowerCase().includes('quota')) {
            reason = 'Rate limit / quota exceeded';
        } else if (errorMessage.toLowerCase().includes('401') || errorMessage.toLowerCase().includes('403')) {
            reason = 'Authentication failed';
        } else if (errorMessage.toLowerCase().includes('503') || errorMessage.toLowerCase().includes('502')) {
            reason = 'Service unavailable';
        }

        logger.info('Creating OpenRouter fallback after runtime error', {
            tenantId,
            originalProvider: config.provider,
            originalModel: requestedModel,
            openRouterModel,
            reason,
            originalError: errorMessage.substring(0, 200)
        });

        try {
            const fallbackModel = new ChatOpenAI({
                model: openRouterModel,
                temperature: config.temperature ?? 0.7,
                maxTokens: config.maxTokens ?? 1000,
                timeout: config.timeout ?? 180000,
                apiKey: openRouterKey,
                configuration: {
                    baseURL: 'https://openrouter.ai/api/v1',
                    defaultHeaders: {
                        ...getOpenRouterHeaders(tenantContext),
                        'X-Title': 'f8synapse Engine (Runtime Fallback)'
                    }
                }
            });

            return {
                model: fallbackModel,
                fallbackInfo: {
                    wasUsed: true,
                    originalProvider: config.provider,
                    originalModel: requestedModel,
                    fallbackProvider: 'openrouter',
                    fallbackModel: openRouterModel,
                    reason
                }
            };
        } catch (fallbackError) {
            logger.error('Failed to create OpenRouter fallback model', {
                tenantId,
                error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
            });
            return null;
        }
    }

    private convertToZodSchema(properties: Record<string, any>): Record<string, z.ZodTypeAny> {
        const zodFields: Record<string, z.ZodTypeAny> = {};

        for (const [key, prop] of Object.entries(properties)) {
            switch (prop.type) {
                case 'string':
                    zodFields[key] = z.string();
                    break;
                case 'number':
                    zodFields[key] = z.number();
                    break;
                case 'boolean':
                    zodFields[key] = z.boolean();
                    break;
                case 'array':
                    zodFields[key] = z.array(z.string()); // Simple array for now
                    break;
                default:
                    zodFields[key] = z.string(); // Default to string
            }
        }

        return zodFields;
    }
}

const _default: LlmNode = new LlmNode();
export default _default;

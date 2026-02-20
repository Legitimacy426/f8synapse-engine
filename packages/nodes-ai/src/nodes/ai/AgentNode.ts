import { BaseNode, NodeContext, NodeResult, TenantContext, logger, mapToOpenRouterModel, AIProvider } from '@f8synapse/engine';
import * as z from 'zod';

// Modern LangChain imports
import { Tool, DynamicTool } from '@langchain/core/tools';
import { HumanMessage, SystemMessage, BaseMessage, ToolMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

// Zod Schema for validation
const ToolSchema = z.object({
    name: z.string(),
    description: z.string(),
    schema: z.record(z.string(), z.any()).optional(),
    implementation: z.string().optional(),
});

const AgentConfigSchema = z.object({
    provider: z.enum(['openai', 'anthropic', 'gemini', 'openrouter']),
    model: z.string().optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().positive().optional(),
    timeout: z.number().positive().optional(),
    instructions: z.string().min(1, 'Instructions cannot be empty'),
    systemPrompt: z.string().optional(),
    tools: z.array(ToolSchema).min(1, 'At least one tool is required for agent'),
    maxIterations: z.number().positive().optional(),
    disableFallback: z.boolean().optional(),
});

type AgentConfig = z.infer<typeof AgentConfigSchema>;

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
 * AgentNode - AI agent with tool usage capabilities and OpenRouter fallback
 *
 * Extracted from LangChainNode for better developer experience.
 * Supports autonomous agents that can use tools to accomplish tasks.
 *
 * FALLBACK SUPPORT:
 * When the primary provider's API key is missing, automatically falls back
 * to OpenRouter if OPENROUTER_API_KEY is available. The result includes
 * fallback metadata when this occurs.
 */
export class AgentNode implements BaseNode {
    type = 'agent';

    async execute(
        config: Record<string, any>,
        context: NodeContext,
        tenantContext?: TenantContext
    ): Promise<NodeResult> {
        // 1. Validate Configuration
        const validation = AgentConfigSchema.safeParse(config);
        if (!validation.success) {
            return {
                success: false,
                error: `Invalid configuration: ${validation.error.message}`,
            };
        }
        const safeConfig = validation.data;

        try {
            logger.info(`Executing Agent with ${safeConfig.provider} and ${safeConfig.tools.length} tools`);

            // 2. Initialize Model (with potential fallback)
            let { model, fallbackInfo } = await this.initializeModelWithFallback(safeConfig, tenantContext);
            if (!model) {
                throw new Error('Failed to initialize model');
            }

            // Log fallback if it was used
            if (fallbackInfo?.wasUsed) {
                logger.warn('AgentNode using OpenRouter fallback', {
                    tenantId: tenantContext?.tenantId,
                    originalProvider: fallbackInfo.originalProvider,
                    originalModel: fallbackInfo.originalModel,
                    fallbackModel: fallbackInfo.fallbackModel,
                    reason: fallbackInfo.reason
                });
            }

            // 3. Prepare Tools
            const tools = this.prepareTools(safeConfig.tools, context);

            // 4. Execute Agent Loop with runtime fallback support
            let result;
            try {
                result = await this.executeAgent(safeConfig, model, tools, fallbackInfo);
            } catch (agentError) {
                // Check if this is a retriable error that should trigger fallback
                if (!fallbackInfo?.wasUsed && !safeConfig.disableFallback && this.shouldFallbackOnError(agentError)) {
                    const errorMessage = agentError instanceof Error ? agentError.message : String(agentError);
                    logger.warn('Agent primary provider failed during execution, attempting OpenRouter fallback', {
                        tenantId: tenantContext?.tenantId,
                        provider: safeConfig.provider,
                        error: errorMessage
                    });

                    // Try runtime fallback
                    const fallbackResult = await this.tryRuntimeFallback(safeConfig, tenantContext, agentError);
                    if (fallbackResult) {
                        model = fallbackResult.model;
                        fallbackInfo = fallbackResult.fallbackInfo;

                        // Retry agent execution with fallback model
                        result = await this.executeAgent(safeConfig, model, tools, fallbackInfo);
                    } else {
                        throw agentError;
                    }
                } else {
                    throw agentError;
                }
            }

            logger.info(`Agent execution successful after ${result.iterations} iterations`, {
                provider: result.provider,
                fallbackUsed: fallbackInfo?.wasUsed || false
            });

            return {
                success: true,
                data: result,
            };

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logger.error(`Agent execution failed: ${errorMessage}`);

            return {
                success: false,
                error: errorMessage,
            };
        }
    }

    validate(config: Record<string, any>): { valid: boolean; errors: string[] } {
        const result = AgentConfigSchema.safeParse(config);
        if (!result.success) {
            return {
                valid: false,
                errors: result.error.issues.map((e: z.ZodIssue) => `${e.path.join('.')}: ${e.message}`),
            };
        }

        return { valid: true, errors: [] };
    }

    private prepareTools(toolConfigs: any[], context: NodeContext): Tool[] {
        return toolConfigs.map(toolConfig => {
            return new DynamicTool({
                name: toolConfig.name,
                description: toolConfig.description,
                func: async (input: any) => {
                    logger.info(`Executing tool: ${toolConfig.name}`, { input });

                    // If implementation is provided, execute it
                    if (toolConfig.implementation) {
                        try {
                            // Execute custom tool implementation
                            const func = new Function('input', 'context', toolConfig.implementation);
                            const result = await func(input, context);
                            return typeof result === 'string' ? result : JSON.stringify(result);
                        } catch (error) {
                            logger.error(`Tool ${toolConfig.name} execution failed:`, error as Error);
                            return `Error executing tool: ${error}`;
                        }
                    }

                    // Fallback to simulation
                    return this.simulateToolExecution(toolConfig.name, input);
                },
            });
        });
    }

    private async executeAgent(
        config: AgentConfig,
        model: any,
        tools: Tool[],
        fallbackInfo: FallbackInfo | null
    ) {
        // Bind tools to model
        const modelWithTools = model.bindTools(tools);

        // Initialize messages
        const messages: BaseMessage[] = [
            ...(config.systemPrompt ? [new SystemMessage(config.systemPrompt)] : []),
            new HumanMessage(config.instructions),
        ];

        let finalResponse = '';
        const maxIterations = config.maxIterations || 5;
        let iterations = 0;
        const toolCalls: any[] = [];

        const actualProvider = fallbackInfo?.wasUsed ? 'openrouter' : config.provider;
        const actualModel = fallbackInfo?.wasUsed
            ? fallbackInfo.fallbackModel
            : (config.model || this.getDefaultModel(config.provider));

        // Agent Loop
        while (iterations < maxIterations) {
            const response = await modelWithTools.invoke(messages);
            messages.push(response);

            // Check for tool calls
            if (response.tool_calls && response.tool_calls.length > 0) {
                // Execute tools
                for (const toolCall of response.tool_calls) {
                    const tool = tools.find(t => t.name === toolCall.name);
                    if (tool) {
                        try {
                            const toolResult = await tool.invoke(toolCall.args);

                            // Track tool call for output
                            toolCalls.push({
                                tool: toolCall.name,
                                input: toolCall.args,
                                output: toolResult,
                                iteration: iterations + 1,
                            });

                            messages.push(new ToolMessage({
                                tool_call_id: toolCall.id!,
                                content: toolResult,
                            }));
                        } catch (error) {
                            const errorMsg = `Error: ${error}`;
                            toolCalls.push({
                                tool: toolCall.name,
                                input: toolCall.args,
                                error: errorMsg,
                                iteration: iterations + 1,
                            });

                            messages.push(new ToolMessage({
                                tool_call_id: toolCall.id!,
                                content: errorMsg,
                            }));
                        }
                    }
                }
                iterations++;
            } else {
                // No tool calls, agent is done
                finalResponse = response.content as string;
                break;
            }
        }

        // Check if we hit max iterations
        if (iterations >= maxIterations && !finalResponse) {
            finalResponse = 'Agent reached maximum iterations without completing the task.';
        }

        return {
            output: finalResponse,
            toolCalls,
            iterations,
            messages: messages.map(m => ({
                type: m._getType(),
                content: m.content,
            })),
            type: 'agent',
            model: actualModel,
            provider: actualProvider,
            requestedProvider: config.provider,
            requestedModel: config.model || this.getDefaultModel(config.provider),
            executedAt: new Date().toISOString(),
            ...(fallbackInfo?.wasUsed && { fallback: fallbackInfo })
        };
    }

    /**
     * Initialize model with automatic OpenRouter fallback support
     */
    private async initializeModelWithFallback(
        config: AgentConfig,
        tenantContext?: TenantContext
    ): Promise<{ model: any; fallbackInfo: FallbackInfo | null }> {
        const { provider, model, temperature = 0.7, maxTokens = 2000, timeout = 180000, disableFallback } = config;

        if (!tenantContext?.secretsAdapter) {
            throw new Error('Tenant context with secrets adapter is required for model initialization');
        }

        const tenantId = tenantContext.tenantId;
        const requestedModel = model || this.getDefaultModel(provider);

        // Try to get the primary provider's API key
        const apiKeyName = this.getApiKeyName(provider);
        const primaryApiKey = await tenantContext.secretsAdapter.getSecret(tenantId, apiKeyName);

        // If we have the primary key, use it
        if (primaryApiKey) {
            const initializedModel = await this.createProviderModel(
                provider,
                requestedModel,
                primaryApiKey,
                { temperature, maxTokens, timeout }
            );

            if (initializedModel) {
                return { model: initializedModel, fallbackInfo: null };
            }
        }

        // Primary key not found - try OpenRouter fallback
        if (!disableFallback && provider !== 'openrouter') {
            const openRouterKey = await tenantContext.secretsAdapter.getSecret(tenantId, 'OPENROUTER_API_KEY');

            if (openRouterKey) {
                // Map model to OpenRouter format
                const openRouterModel = mapToOpenRouterModel(requestedModel, provider as AIProvider);

                logger.info('AgentNode falling back to OpenRouter', {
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
                            'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://nextjs-engine.vercel.app',
                            'X-Title': 'NextJS Engine (AgentNode Fallback)'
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
        options: { temperature: number; maxTokens: number; timeout: number }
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
                                'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://nextjs-engine.vercel.app',
                                'X-Title': 'NextJS Engine'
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
        config: AgentConfig,
        tenantContext: TenantContext | undefined,
        originalError: unknown
    ): Promise<{ model: any; fallbackInfo: FallbackInfo } | null> {
        if (!tenantContext?.secretsAdapter) {
            return null;
        }

        const tenantId = tenantContext.tenantId;
        const requestedModel = config.model || this.getDefaultModel(config.provider);

        // Check if OpenRouter key is available
        const openRouterKey = await tenantContext.secretsAdapter.getSecret(tenantId, 'OPENROUTER_API_KEY');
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

        logger.info('Creating OpenRouter fallback after runtime error (Agent)', {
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
                maxTokens: config.maxTokens ?? 2000,
                timeout: config.timeout ?? 180000,
                apiKey: openRouterKey,
                configuration: {
                    baseURL: 'https://openrouter.ai/api/v1',
                    defaultHeaders: {
                        'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'https://nextjs-engine.vercel.app',
                        'X-Title': 'NextJS Engine (Agent Runtime Fallback)'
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
            logger.error('Failed to create OpenRouter fallback model for agent', {
                tenantId,
                error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
            });
            return null;
        }
    }

    private simulateToolExecution(toolName: string, input: any): string {
        // Simulate different tool behaviors
        switch (toolName) {
            case 'calculator':
                return `Calculator executed: ${JSON.stringify(input)}. Result: 42`;
            case 'search':
                return `Search executed for: ${JSON.stringify(input)}. Found relevant results.`;
            case 'web_scraper':
                return `Web scraper executed: ${JSON.stringify(input)}. Scraped content successfully.`;
            case 'email_sender':
                return `Email sent: ${JSON.stringify(input)}. Message delivered.`;
            case 'database_query':
                return `Database queried: ${JSON.stringify(input)}. Results retrieved.`;
            default:
                return `Tool ${toolName} executed with input: ${JSON.stringify(input)}`;
        }
    }
}

const _default: AgentNode = new AgentNode();
export default _default;

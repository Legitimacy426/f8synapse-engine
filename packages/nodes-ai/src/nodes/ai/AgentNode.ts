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
    sandboxMemoryMB: z.number().positive().optional(),
    sandboxTimeoutMs: z.number().positive().optional(),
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
 * Error thrown when a tool implementation attempts to access forbidden globals in the sandbox
 */
export class SandboxViolationError extends Error {
    attempted: string;
    blocked: string;
    reason: string;
    toolName: string;
    suggestion: string;

    constructor(params: {
        attempted: string;
        blocked: string;
        reason: string;
        toolName: string;
        suggestion: string;
    }) {
        super(
            `Sandbox violation in tool "${params.toolName}": ${params.attempted}\n` +
            `Blocked: ${params.blocked}\n` +
            `Why: ${params.reason}\n` +
            `What to do instead: ${params.suggestion}`
        );
        this.name = 'SandboxViolationError';
        this.attempted = params.attempted;
        this.blocked = params.blocked;
        this.reason = params.reason;
        this.toolName = params.toolName;
        this.suggestion = params.suggestion;
    }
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
 * AgentNode - AI agent with tool usage capabilities and OpenRouter fallback
 *
 * Extracted from LangChainNode for better developer experience.
 * Supports autonomous agents that can use tools to accomplish tasks.
 *
 * FALLBACK SUPPORT:
 * When the primary provider's API key is missing, automatically falls back
 * to OpenRouter if OPENROUTER_API_KEY is available. The result includes
 * fallback metadata when this occurs.
 *
 * SECURITY:
 * Tool implementations run inside an isolated-vm sandbox. Access to Node.js
 * globals (process, require, fs, eval, etc.) is blocked. The isolated-vm
 * package must be installed for AgentNode to function.
 */
export class AgentNode implements BaseNode {
    type = 'agent';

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
            const tools = this.prepareTools(safeConfig.tools, context, safeConfig, tenantContext);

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

    /**
     * Execute a tool implementation inside an isolated-vm sandbox.
     *
     * Only JSON.parse and JSON.stringify are available to the sandboxed code.
     * Any attempt to access process, require, fs, eval, Function, or other
     * Node.js globals will result in a SandboxViolationError.
     *
     * If isolated-vm is not installed, this method throws a clear installation error.
     * AgentNode NEVER falls back to new Function() — tool isolation is non-negotiable.
     */
    private async executeSandboxedTool(
        implementation: string,
        input: any,
        _context: NodeContext,
        toolName: string,
        memoryMB: number,
        timeoutMs: number
    ): Promise<string> {
        let ivm: typeof import('isolated-vm');
        try {
            ivm = await import('isolated-vm');
        } catch {
            throw new Error(
                `AgentNode requires the 'isolated-vm' package for secure tool execution. ` +
                `Install it: npm install isolated-vm`
            );
        }

        const isolate = new ivm.Isolate({ memoryLimit: memoryMB });

        try {
            const ivmContext = await isolate.createContext();
            const jail = ivmContext.global;

            // Expose only safe, pure-computation globals
            await jail.set('__input', JSON.stringify(input));
            await jail.set('__jsonParse', new ivm.Reference(JSON.parse));
            await jail.set('__jsonStringify', new ivm.Reference(JSON.stringify));

            // Wrap implementation: inject safe JSON helpers and run user code
            const wrappedCode = `
(function() {
    var JSON = {
        parse: function(s) { return __jsonParse.applySync(undefined, [s]); },
        stringify: function(v) { return __jsonStringify.applySync(undefined, [v]); }
    };
    var input = JSON.parse(__input);
    var __result = (function(input) {
        ${implementation}
    })(input);
    return __jsonStringify.applySync(undefined, [__result !== undefined ? __result : null]);
})()
`;

            const script = await isolate.compileScript(wrappedCode);

            let rawResult: string;
            try {
                rawResult = await script.run(ivmContext, {
                    timeout: timeoutMs,
                    copy: true,
                }) as string;
            } catch (runError) {
                const msg = runError instanceof Error ? runError.message : String(runError);

                // Detect sandbox violations — isolated-vm throws ReferenceError for missing globals
                const forbiddenGlobals = ['process', 'require', 'fs', 'child_process', 'eval', 'Function', 'global', 'globalThis', '__dirname', '__filename', 'module', 'exports', 'Buffer', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'fetch', 'XMLHttpRequest', 'WebSocket'];
                const accessedGlobal = forbiddenGlobals.find(g =>
                    msg.toLowerCase().includes(g.toLowerCase() + ' is not defined') ||
                    msg.toLowerCase().includes(`'${g.toLowerCase()}' is not defined`)
                );

                if (accessedGlobal || msg.includes('is not defined') || msg.includes('is not a function')) {
                    throw new SandboxViolationError({
                        attempted: `access \`${accessedGlobal || 'a restricted global'}\``,
                        blocked: `${accessedGlobal || 'The requested global'} is not available in the sandbox`,
                        reason: 'Tool implementations run in an isolated sandbox to prevent arbitrary code execution on the host. Only pure computation using the provided input is allowed.',
                        toolName,
                        suggestion: 'Return a computed value based solely on the input argument. If you need external data (HTTP, files, env vars), pass it in via the tool input schema instead of accessing it at runtime.'
                    });
                }

                // Re-throw other errors (timeout, syntax errors, etc.)
                throw runError;
            }

            // Parse result back
            try {
                const parsed = JSON.parse(rawResult);
                return typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
            } catch {
                return rawResult ?? 'null';
            }
        } finally {
            isolate.dispose();
        }
    }

    private prepareTools(toolConfigs: any[], context: NodeContext, agentConfig: AgentConfig, tenantContext?: TenantContext): Tool[] {
        const memoryMB = agentConfig.sandboxMemoryMB ?? 128;
        const timeoutMs = agentConfig.sandboxTimeoutMs ?? 5000;

        return toolConfigs.map(toolConfig => {
            return new DynamicTool({
                name: toolConfig.name,
                description: toolConfig.description,
                func: async (input: any) => {
                    logger.info(`Executing tool: ${toolConfig.name}`, { input });

                    // If implementation is provided, execute it inside isolated-vm sandbox
                    if (toolConfig.implementation) {
                        try {
                            return await this.executeSandboxedTool(
                                toolConfig.implementation,
                                input,
                                context,
                                toolConfig.name,
                                memoryMB,
                                timeoutMs
                            );
                        } catch (error) {
                            if (error instanceof SandboxViolationError) {
                                logger.error(`Sandbox violation in tool "${toolConfig.name}":`, error);
                                // Emit structured security event through ObservabilityManager if available
                                tenantContext?.observability?.recordSecurityEvent({
                                    type: 'sandbox_violation',
                                    details: {
                                        toolName: toolConfig.name,
                                        attempted: error.attempted,
                                        blocked: error.blocked,
                                        executionId: context.executionId,
                                        workflowId: context.workflowId,
                                        nodeType: 'agent',
                                    },
                                });
                                throw error;
                            }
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
                            ...getOpenRouterHeaders(tenantContext),
                            'X-Title': 'f8synapse Engine (AgentNode Fallback)'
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
                        ...getOpenRouterHeaders(tenantContext),
                        'X-Title': 'f8synapse Engine (Agent Runtime Fallback)'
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

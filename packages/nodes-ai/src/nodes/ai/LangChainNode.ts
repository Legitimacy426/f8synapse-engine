import { BaseNode, NodeContext, NodeResult, TenantContext, logger } from '@f8synapse/engine';
import vm from 'vm';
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

const LangChainConfigSchema = z.object({
  type: z.enum(['agent', 'simple_llm', 'tool_agent', 'structured_output']),
  provider: z.enum(['openai', 'anthropic', 'gemini']),
  model: z.string().optional(),
  temperature: z.number().optional(),
  maxTokens: z.number().optional(),
  timeout: z.number().optional(),
  message: z.string(),
  systemPrompt: z.string().optional(),
  tools: z.array(ToolSchema).optional(),
  responseFormat: z.object({
    type: z.literal('object'),
    properties: z.record(z.string(), z.any()),
    required: z.array(z.string()).optional(),
  }).optional(),
  maxIterations: z.number().optional(),
  inputs: z.record(z.string(), z.any()).optional(),
});

type LangChainConfig = z.infer<typeof LangChainConfigSchema>;

export class LangChainNode implements BaseNode {
  type = 'langchain';

  async execute(
    config: Record<string, any>,
    context: NodeContext,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    // 1. Validate Configuration
    const validation = LangChainConfigSchema.safeParse(config);
    if (!validation.success) {
      return {
        success: false,
        error: `Invalid configuration: ${validation.error.message}`,
      };
    }
    const safeConfig = validation.data;

    try {
      logger.info(
        `Executing LangChain ${safeConfig.type} with ${safeConfig.provider}`
      );

      // 2. Initialize Model
      const model = await this.initializeModel(safeConfig, tenantContext);
      if (!model) {
        throw new Error('Failed to initialize model');
      }

      // 3. Prepare Tools (if applicable)
      const tools = this.prepareTools(safeConfig);

      let result;

      // 4. Execute based on Type
      switch (safeConfig.type) {
        case 'simple_llm':
          result = await model.invoke([
            ...(safeConfig.systemPrompt ? [new SystemMessage(safeConfig.systemPrompt)] : []),
            new HumanMessage(safeConfig.message)
          ]);
          result = {
            output: result.content,
            type: 'simple_llm',
            model: safeConfig.model,
            provider: safeConfig.provider,
            executedAt: new Date().toISOString()
          };
          break;

        case 'structured_output':
          if (!safeConfig.responseFormat) throw new Error('Response format required');
          const zodSchema = z.object(this.convertToZodSchema(safeConfig.responseFormat.properties));
          const structuredModel = model.withStructuredOutput(zodSchema);
          const structuredRes = await structuredModel.invoke([
             ...(safeConfig.systemPrompt ? [new SystemMessage(safeConfig.systemPrompt)] : []),
             new HumanMessage(safeConfig.message)
          ]);
          result = {
            structuredResponse: structuredRes,
            type: 'structured_output',
            model: safeConfig.model,
            provider: safeConfig.provider,
            executedAt: new Date().toISOString()
          };
          break;

        case 'agent':
        case 'tool_agent':
          // Use AgentExecutor for actual agent behavior (loops, tool usage)
          result = await this.executeAgent(safeConfig, model, tools);
          break;
      }

      logger.info(`LangChain ${safeConfig.type} execution successful`);

      return {
        success: true,
        data: result
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`LangChain execution failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: Record<string, any>): { valid: boolean; errors: string[] } {
    const result = LangChainConfigSchema.safeParse(config);
    if (!result.success) {
      return {
        valid: false,
        errors: result.error.issues.map((e: z.ZodIssue) => `${e.path.join('.')}: ${e.message}`)
      };
    }

    // Additional logical validation
    const typedConfig = result.data;
    const errors: string[] = [];

    if (typedConfig.type === 'tool_agent' && (!typedConfig.tools || typedConfig.tools.length === 0)) {
      errors.push('Tools are required for tool_agent type');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  private prepareTools(config: LangChainConfig): Tool[] {
    if (!config.tools || config.tools.length === 0) return [];

    return config.tools.map(toolConfig => {
      return new DynamicTool({
        name: toolConfig.name,
        description: toolConfig.description,
        func: async (input: any) => {
          logger.info(`Executing tool: ${toolConfig.name} with input:`, input);
          if (!toolConfig.implementation) {
            return `Tool '${toolConfig.name}' has no implementation. Provide an 'implementation' field with JavaScript code.`;
          }
          return this.executeToolImplementation(toolConfig.implementation, input);
        },
      });
    });
  }

  private executeToolImplementation(implementation: string, input: any): string {
    const sandbox = {
      input,
      JSON,
      Math,
      Date,
      console: {
        log: (...args: any[]) => logger.debug('LangChain tool log:', { args }),
        error: (...args: any[]) => logger.error('LangChain tool error:', { args }),
      },
      process: undefined,
      require: undefined,
      module: undefined,
      exports: undefined,
      __dirname: undefined,
      __filename: undefined,
    };

    const vmContext = vm.createContext(sandbox);
    const code = `(function() { ${implementation} })()`;
    const result = vm.runInContext(code, vmContext, { timeout: 5000 });
    return typeof result === 'string' ? result : JSON.stringify(result);
  }

  private async executeAgent(config: LangChainConfig, model: any, tools: Tool[]) {
    // Bind tools to model
    const modelWithTools = tools.length > 0 ? model.bindTools(tools) : model;

    // Initialize messages
    const messages: BaseMessage[] = [
      ...(config.systemPrompt ? [new SystemMessage(config.systemPrompt)] : []),
      new HumanMessage(config.message)
    ];

    let finalResponse = "";
    const maxIterations = config.maxIterations || 5;
    let iterations = 0;

    // Simple Agent Loop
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
              messages.push(new ToolMessage({
                tool_call_id: toolCall.id!,
                content: toolResult
              }));
            } catch (error) {
              messages.push(new ToolMessage({
                tool_call_id: toolCall.id!,
                content: `Error: ${error}`
              }));
            }
          }
        }
        iterations++;
      } else {
        // No tool calls, we are done
        finalResponse = response.content as string;
        break;
      }
    }

    return {
      output: finalResponse,
      messages: messages, // Return full history including tool calls
      type: 'agent',
      model: config.model,
      provider: config.provider,
      executedAt: new Date().toISOString()
    };
  }

  private async initializeModel(config: LangChainConfig, tenantContext?: TenantContext) {
    const { provider, model, temperature = 0.7, maxTokens = 1000, timeout = 180000 } = config;

    try {
      if (!tenantContext?.secretsAdapter) {
        throw new Error('Tenant context with secrets adapter is required for model initialization');
      }

      const _tenantId = tenantContext.tenantId;

      switch (provider) {
        case 'openai':
          const openaiApiKey = await tenantContext.secretsAdapter.getSecret('OPENAI_API_KEY');
          if (!openaiApiKey) {
            throw new Error('OPENAI_API_KEY not found in tenant secrets');
          }
          return new ChatOpenAI({
            model: model || 'gpt-4o-mini',
            temperature,
            maxTokens,
            timeout,
            apiKey: openaiApiKey,
          });

        case 'anthropic':
          const anthropicApiKey = await tenantContext.secretsAdapter.getSecret('ANTHROPIC_API_KEY');
          if (!anthropicApiKey) {
            throw new Error('ANTHROPIC_API_KEY not found in tenant secrets');
          }
          return new ChatAnthropic({
            model: model || 'claude-3-haiku-20240307',
            temperature,
            maxTokens,
            apiKey: anthropicApiKey,
          });

        case 'gemini':
          const geminiApiKey = await tenantContext.secretsAdapter.getSecret('GEMINI_API_KEY');
          if (!geminiApiKey) {
            throw new Error('GEMINI_API_KEY not found in tenant secrets');
          }
          return new ChatGoogleGenerativeAI({
            model: model || 'gemini-1.5-flash',
            temperature,
            maxOutputTokens: maxTokens,
            apiKey: geminiApiKey,
          });

        default:
          throw new Error(`Unsupported provider: ${provider}`);
      }
    } catch (error) {
      logger.error(`Failed to initialize model: ${error}`);
      return null;
    }
  }

  private getDefaultModel(provider: string): string {
    const models = {
      openai: 'gpt-4o-mini',
      anthropic: 'claude-3-haiku-20240307',
      gemini: 'gemini-1.5-flash'
    };
    return models[provider as keyof typeof models] || 'gpt-4o-mini';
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

const _default: LangChainNode = new LangChainNode();
export default _default;

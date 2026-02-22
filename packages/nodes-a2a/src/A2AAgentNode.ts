import type { INodeImplementation, NodeContext, NodeResult, TenantContext } from '@f8synapse/engine';

/**
 * Configuration for an A2A agent node.
 */
export interface A2AAgentNodeConfig {
  /** Base URL of the remote A2A agent (e.g., "http://remote-agent.example.com") */
  agentBaseUrl: string;
  /** Text message to send to the remote agent */
  messageText: string;
}

/**
 * A2A agent node — delegates a workflow step to a remote A2A-compatible agent.
 *
 * Register as type `a2a_agent`. Requires `tenantContext.a2a` to be set to an
 * A2AClientManager instance before execution.
 *
 * Uses tenantContext.a2a.getClient(baseUrl) for cached client access, so
 * Agent Cards are only fetched once per base URL per TenantContext lifetime.
 *
 * The sendMessage call uses (client as any) because IA2AClientManager.getClient()
 * returns Promise<unknown> to keep the engine package SDK-free. This mirrors the
 * McpToolNode pattern with (client as any).callTool().
 */
export class A2AAgentNode implements INodeImplementation {
  readonly type = 'a2a_agent';

  async execute(
    config: Record<string, unknown>,
    _context: NodeContext,
    tenantContext?: TenantContext,
  ): Promise<NodeResult> {
    if (!tenantContext?.a2a) {
      return {
        success: false,
        error: 'A2A client manager not configured on TenantContext.a2a. Ensure @f8synapse/nodes-a2a A2AClientManager is set on tenantContext.a2a before executing A2A agent nodes.',
      };
    }

    const cfg = config as A2AAgentNodeConfig;

    try {
      const client = await tenantContext.a2a.getClient(cfg.agentBaseUrl);

      const response = await (client as any).sendMessage({
        message: {
          messageId: crypto.randomUUID(),
          role: 'user' as const,
          parts: [{ kind: 'text' as const, text: cfg.messageText }],
          kind: 'message' as const,
        },
      });

      return { success: true, data: response };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

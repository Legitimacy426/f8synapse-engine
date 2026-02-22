import type { INodeImplementation } from '@f8synapse/engine';
import type { NodeContext, NodeResult } from '@f8synapse/engine';
import type { TenantContext } from '@f8synapse/engine';

/**
 * Configuration for an MCP tool node.
 *
 * Tool names are prefixed with the server name to prevent collisions when a
 * workflow uses multiple MCP servers:
 *   toolName = "serverName__rawToolName"
 *
 * McpToolNode strips the prefix before calling the MCP client, so the client
 * always receives the raw tool name as the MCP server expects it.
 */
export interface McpToolConfig {
  /** Pool key and tool name prefix (e.g. "filesystem") */
  serverName: string;
  /** Executable to spawn for the MCP server (e.g. 'npx', 'node') */
  command: string;
  /** Arguments for the subprocess (e.g. ['-y', '@modelcontextprotocol/server-filesystem', '/tmp']) */
  args: string[];
  /** Optional environment variables for the subprocess */
  env?: Record<string, string>;
  /** Prefixed tool name: "serverName__rawToolName" */
  toolName: string;
  /** Arguments to pass to the tool */
  toolArgs?: Record<string, unknown>;
}

/**
 * MCP tool node — calls a named tool on an MCP server and returns the result.
 *
 * Register as type `mcp_tool`. Requires `tenantContext.mcp` to be set to a
 * McpClientManager instance before execution.
 */
export class McpToolNode implements INodeImplementation {
  readonly type = 'mcp_tool';

  async execute(
    config: Record<string, unknown>,
    _context: NodeContext,
    tenantContext?: TenantContext,
  ): Promise<NodeResult> {
    const cfg = config as McpToolConfig;

    // Guard: McpClientManager must be present on TenantContext
    const manager = tenantContext?.mcp;
    if (!manager) {
      return {
        success: false,
        error:
          'McpClientManager not available on TenantContext. Ensure @f8synapse/nodes-mcp McpClientManager is set on tenantContext.mcp before executing MCP tool nodes.',
      };
    }

    try {
      // Connect (or retrieve cached) MCP client
      const client = await manager.getClient(cfg.serverName, {
        command: cfg.command,
        args: cfg.args,
        env: cfg.env,
      });

      // Strip the serverName prefix: "serverName__rawToolName" → "rawToolName"
      // Handles double-underscore separators and tool names without any prefix.
      const rawToolName = cfg.toolName.includes('__')
        ? cfg.toolName.split('__').slice(1).join('__')
        : cfg.toolName;

      // Cast to any — getClient() returns Promise<unknown> from IMcpClientManager
      // so the engine stays free of MCP SDK types; McpClientManager returns Client.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (client as any).callTool({
        name: rawToolName,
        arguments: cfg.toolArgs ?? {},
      });

      return { success: true, data: result.content };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: message };
    }
  }

  validate(config: Record<string, unknown>): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.serverName || typeof config.serverName !== 'string') {
      errors.push('serverName is required and must be a string');
    }
    if (!config.command || typeof config.command !== 'string') {
      errors.push('command is required and must be a string');
    }
    if (!Array.isArray(config.args)) {
      errors.push('args is required and must be an array');
    }
    if (!config.toolName || typeof config.toolName !== 'string') {
      errors.push('toolName is required and must be a string');
    }

    return { valid: errors.length === 0, errors };
  }
}

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { IMcpClientManager } from '@f8synapse/engine';

/**
 * Parameters for connecting to a stdio MCP server.
 */
export interface ServerParams {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/**
 * Per-tenant lazy-connect MCP client pool.
 *
 * Holds one `Client` per named MCP server. On first `getClient()` call for a
 * server, spawns the subprocess and performs the MCP handshake. Subsequent
 * calls return the cached client — no re-connection overhead.
 *
 * Each `TenantContext` should hold its own `McpClientManager` instance.
 * Closing one tenant's manager does not affect other tenants.
 *
 * @param allowedCommands - Optional allowlist of permitted subprocess commands.
 *   When provided, only commands in this list may be spawned via
 *   StdioClientTransport. When omitted (default), all commands are permitted
 *   for backward compatibility.
 *   - `undefined` (default): open policy — any command is permitted
 *   - `string[]` with entries: only listed commands are permitted
 *   - `[]` (empty array): deny all — no command is permitted
 */
export class McpClientManager implements IMcpClientManager {
  private clients = new Map<string, { client: Client; tools: string[] }>();
  private readonly allowedCommands: Set<string> | null;

  constructor(allowedCommands?: string[]) {
    this.allowedCommands = allowedCommands != null ? new Set(allowedCommands) : null;
  }

  /**
   * Returns a connected MCP client for the named server, creating and caching
   * the connection on first call.
   *
   * On first connect: validates the command against the allowlist (if
   * configured), spawns the server via StdioClientTransport, runs the MCP
   * initialize handshake, calls listTools(), and caches prefixed tool names as
   * `${serverName}__${tool.name}`.
   *
   * @throws {Error} If `allowedCommands` was provided and `params.command` is
   *   not in the set.
   */
  async getClient(serverName: string, params: ServerParams): Promise<Client> {
    const existing = this.clients.get(serverName);
    if (existing) return existing.client;

    if (this.allowedCommands !== null && !this.allowedCommands.has(params.command)) {
      throw new Error(
        `MCP server command not in allowlist: "${params.command}". ` +
          `Permitted: ${[...this.allowedCommands].join(', ')}`,
      );
    }

    const transport = new StdioClientTransport({
      command: params.command,
      args: params.args,
      env: params.env,
    });
    const client = new Client({ name: 'f8synapse-engine', version: '0.1.0' });
    await client.connect(transport);

    // Discover and cache prefixed tool names
    const { tools } = await client.listTools();
    const prefixedToolNames = tools.map((t) => `${serverName}__${t.name}`);

    this.clients.set(serverName, { client, tools: prefixedToolNames });
    return client;
  }

  /**
   * Returns the prefixed tool names for a server that has been connected.
   * Returns empty array if the server has not been connected yet.
   */
  listPrefixedTools(serverName: string): string[] {
    return this.clients.get(serverName)?.tools ?? [];
  }

  /**
   * Closes all connected MCP clients and clears the pool.
   * Pending requests on each client will be rejected with CONNECTION_CLOSED.
   * Call this on engine shutdown to avoid zombie subprocesses.
   */
  async closeAll(): Promise<void> {
    for (const [, entry] of this.clients) {
      await entry.client.close();
    }
    this.clients.clear();
  }
}

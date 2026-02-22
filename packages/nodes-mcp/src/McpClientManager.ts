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
 */
export class McpClientManager implements IMcpClientManager {
  private clients = new Map<string, { client: Client; tools: string[] }>();

  /**
   * Returns a connected MCP client for the named server, creating and caching
   * the connection on first call.
   *
   * On first connect: spawns the server via StdioClientTransport, runs the MCP
   * initialize handshake, calls listTools(), and caches prefixed tool names as
   * `${serverName}__${tool.name}`.
   */
  async getClient(serverName: string, params: ServerParams): Promise<Client> {
    const existing = this.clients.get(serverName);
    if (existing) return existing.client;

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

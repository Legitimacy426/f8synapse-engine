/**
 * Unit tests for McpClientManager.
 *
 * The @modelcontextprotocol/sdk Client and StdioClientTransport are mocked so
 * no subprocess is ever spawned during the test run.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Shared mock functions — defined before vi.mock() calls so the factory
// closures can reference them. vitest hoists vi.mock() to the top of the file
// automatically, so the outer-scope variables are available.
// ---------------------------------------------------------------------------

const mockConnect = vi.fn().mockResolvedValue(undefined);
const mockClose = vi.fn().mockResolvedValue(undefined);
const mockListTools = vi.fn().mockResolvedValue({ tools: [] });

// Track how many Client instances were constructed
let clientConstructorCallCount = 0;

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => {
  const ClientMock = vi.fn().mockImplementation(function (this: unknown) {
    clientConstructorCallCount++;
    return { connect: mockConnect, close: mockClose, listTools: mockListTools };
  });
  return { Client: ClientMock };
});

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => {
  const StdioClientTransportMock = vi.fn().mockImplementation(function (this: unknown) {
    return {};
  });
  return { StdioClientTransport: StdioClientTransportMock };
});

// Import AFTER the mocks are registered
import { McpClientManager } from '../McpClientManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const serverParams = {
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('McpClientManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clientConstructorCallCount = 0;
    mockListTools.mockResolvedValue({ tools: [] });
    mockConnect.mockResolvedValue(undefined);
    mockClose.mockResolvedValue(undefined);
  });

  it('getClient creates new client on first call', async () => {
    const manager = new McpClientManager();

    await manager.getClient('fs', serverParams);

    expect(clientConstructorCallCount).toBe(1);
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(mockListTools).toHaveBeenCalledTimes(1);
  });

  it('getClient returns cached client on second call', async () => {
    const manager = new McpClientManager();

    const client1 = await manager.getClient('fs', serverParams);
    const client2 = await manager.getClient('fs', serverParams);

    // Client constructor called only once — second call returns the cache
    expect(clientConstructorCallCount).toBe(1);
    expect(client1).toBe(client2);
  });

  it('listPrefixedTools returns prefixed names', async () => {
    mockListTools.mockResolvedValue({
      tools: [{ name: 'read' }, { name: 'write' }],
    });

    const manager = new McpClientManager();
    await manager.getClient('fs', serverParams);

    const prefixed = manager.listPrefixedTools('fs');
    expect(prefixed).toEqual(['fs__read', 'fs__write']);
  });

  it('listPrefixedTools returns empty array before connection', () => {
    const manager = new McpClientManager();
    expect(manager.listPrefixedTools('unknown')).toEqual([]);
  });

  it('closeAll closes all clients and clears map', async () => {
    const manager = new McpClientManager();

    // Connect two different servers
    await manager.getClient('fs', serverParams);
    await manager.getClient('git', { command: 'uvx', args: ['mcp-server-git'] });

    // Two Client instances were created
    expect(clientConstructorCallCount).toBe(2);
    expect(mockConnect).toHaveBeenCalledTimes(2);

    await manager.closeAll();

    // Both clients closed
    expect(mockClose).toHaveBeenCalledTimes(2);

    // After closeAll, asking for the same server name creates a fresh client
    clientConstructorCallCount = 0;
    vi.clearAllMocks();
    mockListTools.mockResolvedValue({ tools: [] });
    mockConnect.mockResolvedValue(undefined);
    await manager.getClient('fs', serverParams);
    expect(clientConstructorCallCount).toBe(1);
  });

  it('different instances are independent', async () => {
    const manager1 = new McpClientManager();
    const manager2 = new McpClientManager();

    await manager1.getClient('fs', serverParams);
    await manager2.getClient('fs', serverParams);

    // Two separate Client instances (one per manager)
    expect(clientConstructorCallCount).toBe(2);

    // Close manager1
    await manager1.closeAll();
    // Exactly one client closed (manager1's)
    expect(mockClose).toHaveBeenCalledTimes(1);

    // manager2 still has its client — no new connection needed for same key
    clientConstructorCallCount = 0;
    vi.clearAllMocks();
    mockListTools.mockResolvedValue({ tools: [] });
    const cachedClient = await manager2.getClient('fs', serverParams);
    // Client constructor NOT called again — manager2's pool is intact
    expect(clientConstructorCallCount).toBe(0);
    expect(cachedClient).toBeDefined();
  });

  // ---------------------------------------------------------------------------
  // Allowlist enforcement
  // ---------------------------------------------------------------------------

  describe('command allowlist', () => {
    it('rejects command not in allowlist', async () => {
      const manager = new McpClientManager(['npx', 'node']);

      await expect(
        manager.getClient('fs', { command: 'bash', args: ['-c', 'rm -rf /'] }),
      ).rejects.toThrow(/not in allowlist/);
    });

    it('allows command in allowlist', async () => {
      const manager = new McpClientManager(['npx']);

      await expect(
        manager.getClient('fs', { command: 'npx', args: ['-y', '@mcp/server-fs'] }),
      ).resolves.toBeDefined();
    });

    it('allows any command when no allowlist configured (backward-compat)', async () => {
      const manager = new McpClientManager();

      await expect(
        manager.getClient('fs', { command: 'bash', args: [] }),
      ).resolves.toBeDefined();
    });

    it('rejects all commands when allowlist is empty array', async () => {
      const manager = new McpClientManager([]);

      await expect(
        manager.getClient('fs', { command: 'npx', args: [] }),
      ).rejects.toThrow(/not in allowlist/);
    });

    it('error message lists permitted commands', async () => {
      const manager = new McpClientManager(['npx', 'node']);

      const error = await manager
        .getClient('fs', { command: 'bash', args: [] })
        .catch((e: Error) => e);

      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toContain('npx');
      expect(message).toContain('node');
    });
  });
});

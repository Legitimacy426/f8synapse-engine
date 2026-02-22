/**
 * Unit tests for McpToolNode.
 *
 * All MCP SDK interactions are mocked — no real subprocess is spawned.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpToolNode } from '../McpToolNode';
import type { McpToolConfig } from '../McpToolNode';
import type { IMcpClientManager } from '@f8synapse/engine';
import type { TenantContext } from '@f8synapse/engine';
import type { NodeContext } from '@f8synapse/engine';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeNodeContext = (): NodeContext => ({
  workflowId: 'wf-1',
  executionId: 'ex-1',
  variables: {},
  previousResults: {},
});

const makeFakeClient = (callToolResult = { content: [{ type: 'text', text: 'hello' }] }) => ({
  callTool: vi.fn().mockResolvedValue(callToolResult),
});

const makeMockManager = (
  client: ReturnType<typeof makeFakeClient>,
): IMcpClientManager => ({
  getClient: vi.fn().mockResolvedValue(client),
  listPrefixedTools: vi.fn().mockReturnValue([]),
  closeAll: vi.fn().mockResolvedValue(undefined),
});

const baseConfig: McpToolConfig = {
  serverName: 'test-server',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
  toolName: 'test-server__read_file',
};

const makeTenantContext = (manager?: IMcpClientManager): TenantContext => ({
  tenantId: 'tenant-1',
  ...(manager ? { mcp: manager } : {}),
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('McpToolNode', () => {
  let node: McpToolNode;

  beforeEach(() => {
    node = new McpToolNode();
  });

  it('has type "mcp_tool"', () => {
    expect(node.type).toBe('mcp_tool');
  });

  it('returns tool result on success', async () => {
    const fakeClient = makeFakeClient();
    const manager = makeMockManager(fakeClient);
    const ctx = makeTenantContext(manager);

    const result = await node.execute(baseConfig, makeNodeContext(), ctx);

    expect(result.success).toBe(true);
    expect(result.data).toEqual([{ type: 'text', text: 'hello' }]);
  });

  it('strips serverName prefix before calling tool', async () => {
    const fakeClient = makeFakeClient();
    const manager = makeMockManager(fakeClient);
    const ctx = makeTenantContext(manager);

    await node.execute(
      { ...baseConfig, toolName: 'test-server__read_file' },
      makeNodeContext(),
      ctx,
    );

    expect(fakeClient.callTool).toHaveBeenCalledWith({
      name: 'read_file',
      arguments: {},
    });
  });

  it('handles toolName without prefix', async () => {
    const fakeClient = makeFakeClient();
    const manager = makeMockManager(fakeClient);
    const ctx = makeTenantContext(manager);

    await node.execute(
      { ...baseConfig, toolName: 'read_file' },
      makeNodeContext(),
      ctx,
    );

    expect(fakeClient.callTool).toHaveBeenCalledWith({
      name: 'read_file',
      arguments: {},
    });
  });

  it('returns error when McpClientManager not on TenantContext', async () => {
    // tenantContext without mcp field
    const ctx = makeTenantContext(undefined);

    const result = await node.execute(baseConfig, makeNodeContext(), ctx);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/McpClientManager/);
  });

  it('returns error when tenantContext is undefined', async () => {
    const result = await node.execute(baseConfig, makeNodeContext(), undefined);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/McpClientManager/);
  });

  it('returns error when getClient throws', async () => {
    const manager: IMcpClientManager = {
      getClient: vi.fn().mockRejectedValue(new Error('spawn failed')),
      listPrefixedTools: vi.fn().mockReturnValue([]),
      closeAll: vi.fn().mockResolvedValue(undefined),
    };
    const ctx = makeTenantContext(manager);

    const result = await node.execute(baseConfig, makeNodeContext(), ctx);

    expect(result.success).toBe(false);
    expect(result.error).toBe('spawn failed');
  });

  it('validate() rejects config missing required fields', () => {
    const result = node.validate!({});

    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    // Each required field should be mentioned
    expect(result.errors.some((e) => e.includes('serverName'))).toBe(true);
    expect(result.errors.some((e) => e.includes('command'))).toBe(true);
    expect(result.errors.some((e) => e.includes('args'))).toBe(true);
    expect(result.errors.some((e) => e.includes('toolName'))).toBe(true);
  });

  it('validate() accepts valid config', () => {
    const result = node.validate!(baseConfig);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
});

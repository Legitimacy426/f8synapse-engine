/**
 * Unit tests for McpServerAdapter.
 *
 * All MCP SDK classes are mocked — no real subprocess or stdio connection is created.
 * WorkflowEngine is mocked via vi.fn() to control executeWorkflow behavior.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// ---------------------------------------------------------------------------
// Mock MCP SDK modules before importing the adapter
// ---------------------------------------------------------------------------

const mockRegisterTool = vi.fn();
const mockConnect = vi.fn().mockResolvedValue(undefined);
const mockMcpServerConstructor = vi.fn();

vi.mock('@modelcontextprotocol/sdk/server/mcp.js', () => ({
  McpServer: class MockMcpServer {
    constructor(serverInfo: { name: string; version: string }) {
      mockMcpServerConstructor(serverInfo);
    }
    registerTool = mockRegisterTool;
    connect = mockConnect;
  },
}));

const mockStdioTransportConstructor = vi.fn();

vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: class MockStdioServerTransport {
    constructor() {
      mockStdioTransportConstructor();
    }
  },
}));

// ---------------------------------------------------------------------------
// Import adapter AFTER mocks are in place
// ---------------------------------------------------------------------------

import { startMcpServer } from '../McpServerAdapter';
import type { WorkflowDefinition } from '@f8synapse/engine';
import type { WorkflowEngine } from '@f8synapse/engine';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeWorkflow = (
  name: string,
  options: Partial<WorkflowDefinition> = {}
): WorkflowDefinition => ({
  name,
  version: '2.0',
  startNode: 'start',
  nodes: {
    start: { id: 'start', type: 'passthrough', config: {}, next: undefined },
  },
  ...options,
});

const makeEngine = (
  resolveValue: Record<string, unknown> = { output: 'done' },
  rejectWith?: Error
) => {
  const executeWorkflow = rejectWith
    ? vi.fn().mockRejectedValue(rejectWith)
    : vi.fn().mockResolvedValue({ results: resolveValue });
  return { executeWorkflow } as unknown as WorkflowEngine;
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('McpServerAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConnect.mockResolvedValue(undefined);
  });

  // -------------------------------------------------------------------------
  // Test 1: registers each workflow as an MCP tool
  // -------------------------------------------------------------------------

  it('registers each workflow as an MCP tool', async () => {
    const engine = makeEngine();
    const workflows: Record<string, WorkflowDefinition> = {
      'search-web': makeWorkflow('search-web', {
        description: 'Search the web',
      }),
      'send-email': makeWorkflow('send-email', {
        description: 'Send an email',
      }),
    };

    await startMcpServer(engine, workflows);

    expect(mockRegisterTool).toHaveBeenCalledTimes(2);

    const callNames = mockRegisterTool.mock.calls.map(([name]) => name);
    expect(callNames).toContain('search-web');
    expect(callNames).toContain('send-email');

    // Verify descriptions are passed
    const searchCall = mockRegisterTool.mock.calls.find(([name]) => name === 'search-web');
    expect(searchCall![1].description).toBe('Search the web');

    const emailCall = mockRegisterTool.mock.calls.find(([name]) => name === 'send-email');
    expect(emailCall![1].description).toBe('Send an email');
  });

  // -------------------------------------------------------------------------
  // Test 2: builds input schema from workflow inputs
  // -------------------------------------------------------------------------

  it('builds input schema from workflow inputs', async () => {
    const engine = makeEngine();
    const workflow = makeWorkflow('query-workflow', {
      inputs: {
        query: { type: 'string', required: true, description: 'Search query' },
        limit: { type: 'number', required: false, description: 'Result limit' },
      },
    });

    await startMcpServer(engine, { 'query-workflow': workflow });

    expect(mockRegisterTool).toHaveBeenCalledTimes(1);
    const [, config] = mockRegisterTool.mock.calls[0];

    // inputSchema should have both fields
    expect(config.inputSchema).toBeDefined();
    expect(config.inputSchema).toHaveProperty('query');
    expect(config.inputSchema).toHaveProperty('limit');

    // required field is z.string() (no .optional()), optional field has .optional()
    // We inspect the _zod or _def property to check optionality via zod's internal structure
    const querySchema = config.inputSchema.query;
    const limitSchema = config.inputSchema.limit;

    // A plain z.string() is not optional; z.string().optional() wraps in ZodOptional
    // Zod v4: check _zod.def.type or _def.typeName
    const isOptional = (schema: unknown): boolean => {
      const s = schema as Record<string, unknown>;
      // Zod v4 internal check
      if (s._zod && typeof s._zod === 'object') {
        const zod = s._zod as Record<string, unknown>;
        if (zod.def && typeof zod.def === 'object') {
          const def = zod.def as Record<string, unknown>;
          return def.type === 'optional';
        }
      }
      // Zod v3 internal check
      if (s._def && typeof s._def === 'object') {
        const def = s._def as Record<string, unknown>;
        return def.typeName === 'ZodOptional';
      }
      return false;
    };

    expect(isOptional(querySchema)).toBe(false);
    expect(isOptional(limitSchema)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Test 3: tool handler executes workflow and returns JSON result
  // -------------------------------------------------------------------------

  it('tool handler executes workflow and returns JSON result', async () => {
    const resultData = { answer: 42, status: 'ok' };
    const engine = makeEngine(resultData);
    const workflow = makeWorkflow('compute');

    await startMcpServer(engine, { compute: workflow });

    expect(mockRegisterTool).toHaveBeenCalledTimes(1);
    const [, , handler] = mockRegisterTool.mock.calls[0];

    // Invoke the handler directly
    const args = { input: 'test' };
    const result = await handler(args);

    // Verify executeWorkflow was called with the definition and args
    expect(engine.executeWorkflow).toHaveBeenCalledWith(workflow, args);

    // Verify result is JSON-serialized results
    expect(result).toEqual({
      content: [
        {
          type: 'text',
          text: JSON.stringify(resultData),
        },
      ],
    });
  });

  // -------------------------------------------------------------------------
  // Test 4: tool handler returns isError:true on workflow failure
  // -------------------------------------------------------------------------

  it('tool handler returns isError:true on workflow failure', async () => {
    const engine = makeEngine({}, new Error('workflow exploded'));
    const workflow = makeWorkflow('risky-workflow');

    await startMcpServer(engine, { 'risky-workflow': workflow });

    const [, , handler] = mockRegisterTool.mock.calls[0];
    const result = await handler({});

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Error: workflow exploded');
  });

  // -------------------------------------------------------------------------
  // Test 5: handles workflows with no inputs
  // -------------------------------------------------------------------------

  it('handles workflows with no inputs', async () => {
    const engine = makeEngine();
    const workflow = makeWorkflow('no-inputs-workflow');
    // No inputs field set

    await expect(
      startMcpServer(engine, { 'no-inputs-workflow': workflow })
    ).resolves.not.toThrow();

    expect(mockRegisterTool).toHaveBeenCalledTimes(1);
    const [, config] = mockRegisterTool.mock.calls[0];

    // inputSchema should be an empty object (no keys), not undefined
    expect(config.inputSchema).toBeDefined();
    expect(Object.keys(config.inputSchema)).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Test 6: uses custom server name and version from options
  // -------------------------------------------------------------------------

  it('uses custom server name and version from options', async () => {
    const engine = makeEngine();

    await startMcpServer(engine, {}, { name: 'my-server', version: '2.0.0' });

    expect(mockMcpServerConstructor).toHaveBeenCalledWith({
      name: 'my-server',
      version: '2.0.0',
    });
  });

  // -------------------------------------------------------------------------
  // Test 7: no console.log in source file (MCP-05 belt-and-suspenders)
  // -------------------------------------------------------------------------

  it('no console.log in source file (MCP-05)', () => {
    const adapterPath = resolve(
      __dirname,
      '../McpServerAdapter.ts'
    );
    const source = readFileSync(adapterPath, 'utf-8');

    // Split into lines and find any lines that call console.log() (not just the comment)
    const lines = source.split('\n');
    const violations = lines.filter(
      (line) => !line.trimStart().startsWith('//') && line.includes('console.log(')
    );

    expect(violations).toHaveLength(0);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Pool, QueryResult } from 'pg';
import { PostgresExecutionStore } from '../PostgresExecutionStore.js';
import { PostgresSecretsAdapter } from '../PostgresSecretsAdapter.js';
import type { PersistentWorkflowExecution, UUID } from '@f8synapse/engine';

// ---------------------------------------------------------------------------
// Mock pg Pool
// ---------------------------------------------------------------------------

/**
 * Creates a minimal Pool mock where pool.query() returns the provided rows.
 * Tests can override `mockQuery` to simulate different query results.
 */
function createMockPool(defaultRows: Record<string, unknown>[] = [], rowCount = 0): {
  pool: Pool;
  mockQuery: ReturnType<typeof vi.fn>;
} {
  const mockQuery = vi.fn().mockResolvedValue({
    rows: defaultRows,
    rowCount,
    command: 'SELECT',
    oid: 0,
    fields: [],
  } as unknown as QueryResult);

  const mockEnd = vi.fn().mockResolvedValue(undefined);

  const pool = {
    query: mockQuery,
    end: mockEnd,
  } as unknown as Pool;

  return { pool, mockQuery };
}

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const TENANT_ID = 'test-tenant-001';
const EXEC_ID = 'exec-id-uuid-001' as UUID;

function makeExecution(overrides: Partial<PersistentWorkflowExecution> = {}): PersistentWorkflowExecution {
  return {
    id: EXEC_ID,
    workflowId: 'workflow-001',
    status: 'running',
    startedAt: Date.now(),
    variables: {},
    results: {},
    completedNodes: [],
    ...overrides,
  } as unknown as PersistentWorkflowExecution;
}

// ---------------------------------------------------------------------------
// PostgresExecutionStore tests
// ---------------------------------------------------------------------------

describe('PostgresExecutionStore', () => {
  let pool: Pool;
  let mockQuery: ReturnType<typeof vi.fn>;
  let store: PostgresExecutionStore;

  beforeEach(() => {
    const mock = createMockPool();
    pool = mock.pool;
    mockQuery = mock.mockQuery;
    store = new PostgresExecutionStore(TENANT_ID, pool);
  });

  // Test 1: initialize() calls pool.query with DDL
  it('initialize() calls pool.query with CREATE TABLE DDL', async () => {
    const result = await store.initialize();

    expect(result.success).toBe(true);
    // The DDL call passes the full schema.sql string to pool.query
    expect(mockQuery).toHaveBeenCalledOnce();
    const [ddlArg] = mockQuery.mock.calls[0];
    expect(ddlArg).toContain('CREATE TABLE IF NOT EXISTS');
    expect(ddlArg).toContain('f8synapse_executions');
    expect(ddlArg).toContain('f8synapse_secrets');
  });

  // Test 2: save(execution) calls pool.query with INSERT and parameterized values
  it('save(execution) calls pool.query with INSERT and correct parameterized values', async () => {
    const execution = makeExecution();
    const result = await store.save(execution);

    expect(result.success).toBe(true);
    expect(mockQuery).toHaveBeenCalledOnce();
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('INSERT INTO f8synapse_executions');
    expect(params).toContain(EXEC_ID);
    expect(params).toContain(TENANT_ID);
    expect(params).toContain(execution.workflowId);
    expect(params).toContain(execution.status);
  });

  // Test 3: load(executionId) returns parsed execution from JSONB row
  it('load(executionId) returns parsed execution from JSONB row', async () => {
    const execution = makeExecution();
    // pg returns JSONB as a parsed object (driver handles JSON parse)
    const { pool: p, mockQuery: mq } = createMockPool([{ state: execution }]);
    const s = new PostgresExecutionStore(TENANT_ID, p);

    const result = await s.load(EXEC_ID);

    expect(result.success).toBe(true);
    expect(result.data).toEqual(execution);
    const [sql, params] = mq.mock.calls[0];
    expect(sql).toContain('f8synapse_executions');
    expect(params).toContain(EXEC_ID);
    expect(params).toContain(TENANT_ID);
  });

  // Test 4: load(nonExistentId) returns { success: true, data: undefined } when rows empty
  it('load(nonExistentId) returns { success: true, data: undefined } when rows empty', async () => {
    const { pool: p } = createMockPool([]);
    const s = new PostgresExecutionStore(TENANT_ID, p);

    const result = await s.load('non-existent-id' as UUID);

    expect(result.success).toBe(true);
    expect(result.data).toBeUndefined();
  });

  // Test 5: list() scopes query by tenant_id
  it('list() scopes query by tenant_id', async () => {
    const result = await store.list();

    expect(result.success).toBe(true);
    expect(mockQuery).toHaveBeenCalledOnce();
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('tenant_id');
    expect(params).toContain(TENANT_ID);
  });

  // Test 6: delete(executionId) executes DELETE with correct WHERE clause
  it('delete(executionId) executes DELETE with correct WHERE clause', async () => {
    const { pool: p, mockQuery: mq } = createMockPool([], 1);
    const s = new PostgresExecutionStore(TENANT_ID, p);

    const result = await s.delete(EXEC_ID);

    expect(result.success).toBe(true);
    expect(result.data).toBe(true);
    const [sql, params] = mq.mock.calls[0];
    expect(sql).toContain('DELETE FROM f8synapse_executions');
    expect(sql).toContain('tenant_id');
    expect(params).toContain(EXEC_ID);
    expect(params).toContain(TENANT_ID);
  });

  // Test 7: close() calls pool.end()
  it('close() calls pool.end()', async () => {
    const result = await store.close();

    expect(result.success).toBe(true);
    expect((pool.end as ReturnType<typeof vi.fn>)).toHaveBeenCalledOnce();
  });

  // Additional: list() with status filter passes filter as parameterized value
  it('list() with status filter passes status as parameterized value', async () => {
    await store.list({ status: 'running' });

    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('ANY');
    expect(params).toContainEqual(['running']);
  });

  // Additional: saveCheckpoint() inserts into f8synapse_checkpoints
  it('saveCheckpoint() inserts into f8synapse_checkpoints with tenant_id', async () => {
    const checkpoint = {
      id: 'cp-id-001' as UUID,
      executionId: EXEC_ID,
      nodeId: 'node-1',
      timestamp: Date.now(),
      state: { currentNode: 'node-1', variables: {}, results: {}, status: 'running' as const },
    };
    const result = await store.saveCheckpoint(checkpoint);

    expect(result.success).toBe(true);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('f8synapse_checkpoints');
    expect(params).toContain(TENANT_ID);
    expect(params).toContain(checkpoint.id);
  });

  // Additional: addAuditEntry() inserts with parameterized values
  it('addAuditEntry() inserts audit entry with parameterized values', async () => {
    const entry = {
      id: 'audit-001' as UUID,
      executionId: EXEC_ID,
      timestamp: Date.now(),
      eventType: 'execution_started' as const,
      details: { before: null, after: { status: 'running' } },
    };
    const result = await store.addAuditEntry(entry);

    expect(result.success).toBe(true);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('f8synapse_audit');
    expect(params).toContain(TENANT_ID);
    expect(params).toContain(entry.id);
  });
});

// ---------------------------------------------------------------------------
// PostgresSecretsAdapter tests
// ---------------------------------------------------------------------------

describe('PostgresSecretsAdapter', () => {
  let pool: Pool;
  let mockQuery: ReturnType<typeof vi.fn>;
  let adapter: PostgresSecretsAdapter;

  beforeEach(() => {
    const mock = createMockPool();
    pool = mock.pool;
    mockQuery = mock.mockQuery;
    adapter = new PostgresSecretsAdapter(TENANT_ID, pool);
  });

  // Test 8: getSecret(key) returns value string when found
  it('getSecret(key) returns value string when found', async () => {
    const { pool: p, mockQuery: mq } = createMockPool([{ value: 'sk-secret-value' }]);
    const a = new PostgresSecretsAdapter(TENANT_ID, p);

    const value = await a.getSecret('API_KEY');

    expect(value).toBe('sk-secret-value');
    const [sql, params] = mq.mock.calls[0];
    expect(sql).toContain('f8synapse_secrets');
    expect(params).toContain(TENANT_ID);
    expect(params).toContain('API_KEY');
  });

  // Test 9: getSecret(key) returns null when not found (empty rows)
  it('getSecret(key) returns null when not found (empty rows)', async () => {
    const value = await adapter.getSecret('NONEXISTENT_KEY');

    expect(value).toBeNull();
    expect(mockQuery).toHaveBeenCalledOnce();
  });

  // Test 10: setSecret(key, value) executes INSERT ... ON CONFLICT with correct params
  it('setSecret(key, value) executes INSERT ... ON CONFLICT with correct params', async () => {
    await adapter.setSecret('API_KEY', 'my-secret-value');

    expect(mockQuery).toHaveBeenCalledOnce();
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain('INSERT INTO f8synapse_secrets');
    expect(sql).toContain('ON CONFLICT');
    expect(sql).toContain('DO UPDATE SET value');
    expect(params).toContain(TENANT_ID);
    expect(params).toContain('API_KEY');
    expect(params).toContain('my-secret-value');
  });

  // Additional: getSecret scopes by tenant_id in parameterized query
  it('getSecret() scopes query by tenant_id', async () => {
    await adapter.getSecret('MY_KEY');

    const [, params] = mockQuery.mock.calls[0];
    expect(params[0]).toBe(TENANT_ID);
    expect(params[1]).toBe('MY_KEY');
  });
});

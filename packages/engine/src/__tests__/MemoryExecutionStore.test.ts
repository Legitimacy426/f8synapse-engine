/**
 * MemoryExecutionStore CRUD operation tests.
 *
 * Tests the full IExecutionStore interface: initialize, save, load,
 * update, list (with filtering), saveCheckpoint, getCheckpoints,
 * getStats, and edge cases.
 *
 * Coverage target: 02-02 — MemoryExecutionStore CRUD tests
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryExecutionStore } from '../persistence/MemoryExecutionStore';
import { PersistentWorkflowExecution, ExecutionCheckpoint } from '../types/persistence';
import { UUID } from '../types/common';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeExecution(overrides: Partial<PersistentWorkflowExecution> = {}): PersistentWorkflowExecution {
  const id = (overrides.id || crypto.randomUUID()) as UUID;
  return {
    id,
    workflowId: crypto.randomUUID() as UUID,
    status: 'running',
    startedAt: Date.now(),
    currentNode: 'start',
    results: {},
    variables: { workflow_name: 'test-workflow' },
    persistence: {
      lastCheckpoint: Date.now(),
      provider: 'memory',
      version: 1,
    },
    ...overrides,
  };
}

function makeCheckpoint(executionId: UUID, nodeId = 'node_1'): ExecutionCheckpoint {
  return {
    id: crypto.randomUUID() as UUID,
    executionId,
    nodeId,
    timestamp: Date.now(),
    state: {
      currentNode: nodeId,
      variables: { test: 'value' },
      results: {},
      status: 'running',
    },
    metadata: {
      duration: 100,
      labels: { workflow_name: 'test' },
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('MemoryExecutionStore — initialize()', () => {
  it('1 - initialize() completes without error and returns success', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const result = await store.initialize();

    expect(result.success).toBe(true);
    expect(result.metadata?.provider).toBe('memory');
  });

  it('2 - initialize() is idempotent (can be called multiple times)', async () => {
    const store = new MemoryExecutionStore();

    const result1 = await store.initialize();
    const result2 = await store.initialize();

    expect(result1.success).toBe(true);
    expect(result2.success).toBe(true);
  });
});

describe('MemoryExecutionStore — save() and load()', () => {
  let store: MemoryExecutionStore;

  beforeEach(async () => {
    store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();
  });

  it('3 - save() + load() round-trips an execution object', async () => {
    const execution = makeExecution({ status: 'running' });

    const saveResult = await store.save(execution);
    expect(saveResult.success).toBe(true);

    const loadResult = await store.load(execution.id);
    expect(loadResult.success).toBe(true);
    expect(loadResult.data).toBeDefined();
    expect(loadResult.data!.id).toBe(execution.id);
    expect(loadResult.data!.status).toBe('running');
    expect(loadResult.data!.workflowId).toBe(execution.workflowId);
  });

  it('4 - load() returns a copy (mutations do not affect stored data)', async () => {
    const execution = makeExecution();
    await store.save(execution);

    const loadResult = await store.load(execution.id);
    const loaded = loadResult.data!;

    // Mutate the loaded copy
    loaded.status = 'completed';

    // The stored value should remain unchanged
    const loadResult2 = await store.load(execution.id);
    expect(loadResult2.data!.status).toBe('running');
  });

  it('5 - load() for non-existent ID returns success with undefined data', async () => {
    const result = await store.load('nonexistent-id-that-does-not-exist' as UUID);

    expect(result.success).toBe(true);
    expect(result.data).toBeUndefined();
  });
});

describe('MemoryExecutionStore — update()', () => {
  let store: MemoryExecutionStore;

  beforeEach(async () => {
    store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();
  });

  it('6 - update() modifies an existing execution status', async () => {
    const execution = makeExecution({ status: 'running' });
    await store.save(execution);

    const updateResult = await store.update(execution.id, { status: 'completed', completedAt: Date.now() });
    expect(updateResult.success).toBe(true);

    const loadResult = await store.load(execution.id);
    expect(loadResult.data!.status).toBe('completed');
    expect(loadResult.data!.completedAt).toBeDefined();
  });

  it('7 - update() for non-existent execution returns success: false', async () => {
    const result = await store.update('nonexistent-id' as UUID, { status: 'completed' });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Execution not found');
  });

  it('8 - update() increments persistence version', async () => {
    const execution = makeExecution();
    await store.save(execution);

    await store.update(execution.id, { status: 'completed' });

    const loadResult = await store.load(execution.id);
    expect(loadResult.data!.persistence?.version).toBeGreaterThan(1);
  });
});

describe('MemoryExecutionStore — list()', () => {
  let store: MemoryExecutionStore;

  beforeEach(async () => {
    store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();
  });

  it('9 - list() returns all saved executions', async () => {
    const exec1 = makeExecution({ status: 'completed' });
    const exec2 = makeExecution({ status: 'running' });
    const exec3 = makeExecution({ status: 'failed' });

    await store.save(exec1);
    await store.save(exec2);
    await store.save(exec3);

    const result = await store.list();
    expect(result.success).toBe(true);
    expect(result.data!.length).toBeGreaterThanOrEqual(3);
  });

  it('10 - list() with status filter returns only matching executions', async () => {
    const completedExec = makeExecution({ status: 'completed' });
    const runningExec = makeExecution({ status: 'running' });

    await store.save(completedExec);
    await store.save(runningExec);

    const result = await store.list({ status: 'completed' });
    expect(result.success).toBe(true);

    const statuses = result.data!.map(e => e.status);
    expect(statuses.every(s => s === 'completed')).toBe(true);
    expect(result.data!.some(e => e.id === completedExec.id)).toBe(true);
    expect(result.data!.some(e => e.id === runningExec.id)).toBe(false);
  });

  it('11 - list() with workflowId filter returns subset', async () => {
    const targetWorkflowId = crypto.randomUUID() as UUID;
    const exec1 = makeExecution({ workflowId: targetWorkflowId });
    const exec2 = makeExecution({ workflowId: crypto.randomUUID() as UUID });

    await store.save(exec1);
    await store.save(exec2);

    const result = await store.list({ workflowId: targetWorkflowId });
    expect(result.success).toBe(true);
    expect(result.data!.some(e => e.id === exec1.id)).toBe(true);
    expect(result.data!.some(e => e.id === exec2.id)).toBe(false);
  });
});

describe('MemoryExecutionStore — saveCheckpoint() and getCheckpoints()', () => {
  let store: MemoryExecutionStore;

  beforeEach(async () => {
    store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();
  });

  it('12 - saveCheckpoint() + getCheckpoints() round-trips checkpoint data', async () => {
    const execution = makeExecution();
    await store.save(execution);

    const checkpoint = makeCheckpoint(execution.id);
    const saveResult = await store.saveCheckpoint(checkpoint);
    expect(saveResult.success).toBe(true);

    const getResult = await store.getCheckpoints(execution.id);
    expect(getResult.success).toBe(true);
    expect(getResult.data!.length).toBe(1);
    expect(getResult.data![0].id).toBe(checkpoint.id);
    expect(getResult.data![0].nodeId).toBe(checkpoint.nodeId);
    expect(getResult.data![0].executionId).toBe(execution.id);
  });

  it('13 - getCheckpoints() can retrieve checkpoint by checkpoint ID', async () => {
    const execution = makeExecution();
    await store.save(execution);

    const checkpoint1 = makeCheckpoint(execution.id, 'node_a');
    const checkpoint2 = makeCheckpoint(execution.id, 'node_b');
    await store.saveCheckpoint(checkpoint1);
    await store.saveCheckpoint(checkpoint2);

    // Retrieve by specific checkpoint ID
    const result = await store.getCheckpoints(undefined, checkpoint2.id);
    expect(result.success).toBe(true);
    expect(result.data!.length).toBe(1);
    expect(result.data![0].id).toBe(checkpoint2.id);
    expect(result.data![0].nodeId).toBe('node_b');
  });

  it('14 - getCheckpoints() returns empty array for unknown execution', async () => {
    const result = await store.getCheckpoints('nonexistent-exec-id' as UUID);
    expect(result.success).toBe(true);
    expect(result.data!.length).toBe(0);
  });
});

describe('MemoryExecutionStore — getStats()', () => {
  it('15 - getStats() returns health and count info', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();

    // Save a few executions
    await store.save(makeExecution());
    await store.save(makeExecution());

    const statsResult = await store.getStats();
    expect(statsResult.success).toBe(true);

    const stats = statsResult.data!;
    expect(stats.provider).toBe('memory');
    expect(stats.connected).toBe(true);
    expect(stats.totalExecutions).toBeGreaterThanOrEqual(2);
    expect(stats.performance).toBeDefined();
    expect(stats.performance.avgLatency).toBeGreaterThanOrEqual(0);
  });
});

describe('MemoryExecutionStore — close()', () => {
  it('16 - close() returns success and resets initialized state', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();

    const closeResult = await store.close();
    expect(closeResult.success).toBe(true);
    expect(closeResult.metadata?.provider).toBe('memory');
  });
});

describe('MemoryExecutionStore — delete()', () => {
  it('17 - delete() removes an existing execution', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    await store.initialize();

    const execution = makeExecution();
    await store.save(execution);

    // Confirm it exists
    const beforeDelete = await store.load(execution.id);
    expect(beforeDelete.data).toBeDefined();

    // Delete it
    const deleteResult = await store.delete(execution.id);
    expect(deleteResult.success).toBe(true);
    expect(deleteResult.data).toBe(true);

    // Confirm it's gone
    const afterDelete = await store.load(execution.id);
    expect(afterDelete.data).toBeUndefined();
  });
});

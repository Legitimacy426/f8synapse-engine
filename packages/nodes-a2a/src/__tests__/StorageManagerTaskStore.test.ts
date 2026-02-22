import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Task } from '@a2a-js/sdk';
import type { IExecutionStore, PersistentWorkflowExecution, StorageOperationResult } from '@f8synapse/engine';
import { StorageManagerTaskStore } from '../StorageManagerTaskStore';

/**
 * In-memory mock for IExecutionStore.
 * Only save() and load() are used by StorageManagerTaskStore — all other methods are no-ops.
 */
function createMockStore(): IExecutionStore {
  const data = new Map<string, PersistentWorkflowExecution>();

  return {
    save: vi.fn(async (execution: PersistentWorkflowExecution): Promise<StorageOperationResult<void>> => {
      data.set(execution.id, execution);
      return { success: true };
    }),
    load: vi.fn(async (executionId: string): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>> => {
      const found = data.get(executionId);
      return { success: true, data: found };
    }),
    saveWorkflow: vi.fn(async () => ({ success: true })),
    update: vi.fn(async () => ({ success: true })),
    getWorkflow: vi.fn(async () => ({ success: true, data: undefined })),
    list: vi.fn(async () => ({ success: true, data: [] })),
    delete: vi.fn(async () => ({ success: true, data: true })),
    saveCheckpoint: vi.fn(async () => ({ success: true })),
    getCheckpoints: vi.fn(async () => ({ success: true, data: [] })),
    addAuditEntry: vi.fn(async () => ({ success: true })),
    getAuditTrail: vi.fn(async () => ({ success: true, data: [] })),
    batch: vi.fn(async () => ({ success: true, data: [] })),
    getStats: vi.fn(async () => ({
      success: true,
      data: {
        provider: 'memory',
        connected: true,
        totalExecutions: 0,
        performance: { avgLatency: 0, operationsPerSecond: 0, errorRate: 0 },
      },
    })),
    cleanup: vi.fn(async () => ({ success: true, data: { deletedCount: 0 } })),
    initialize: vi.fn(async () => ({ success: true })),
    close: vi.fn(async () => ({ success: true })),
  } satisfies IExecutionStore;
}

const makeTask = (id: string): Task => ({
  id,
  kind: 'task',
  contextId: `ctx-${id}`,
  status: {
    state: 'completed',
    timestamp: new Date().toISOString(),
  },
});

describe('StorageManagerTaskStore', () => {
  let store: IExecutionStore;

  beforeEach(() => {
    store = createMockStore();
  });

  it('save() stores a Task and load() retrieves it', async () => {
    const taskStore = new StorageManagerTaskStore(store);
    const task = makeTask('task-001');

    await taskStore.save(task);
    const loaded = await taskStore.load('task-001');

    expect(loaded).toBeDefined();
    expect(loaded?.id).toBe('task-001');
    expect(loaded?.contextId).toBe('ctx-task-001');
  });

  it('load() returns undefined for a non-existent taskId', async () => {
    const taskStore = new StorageManagerTaskStore(store);

    const result = await taskStore.load('does-not-exist');

    expect(result).toBeUndefined();
  });

  it('task state survives a simulated restart (new TaskStore instance, same IExecutionStore)', async () => {
    // First instance — save the task
    const firstInstance = new StorageManagerTaskStore(store);
    const task = makeTask('restart-task');
    await firstInstance.save(task);

    // Second instance backed by the same store — simulates a restart
    const secondInstance = new StorageManagerTaskStore(store);
    const loaded = await secondInstance.load('restart-task');

    expect(loaded).toBeDefined();
    expect(loaded?.id).toBe('restart-task');
  });

  it('save() overwrites an existing task with the same taskId', async () => {
    const taskStore = new StorageManagerTaskStore(store);

    const original = makeTask('overwrite-task');
    await taskStore.save(original);

    const updated: Task = {
      ...original,
      status: { state: 'failed', timestamp: new Date().toISOString() },
    };
    await taskStore.save(updated);

    const loaded = await taskStore.load('overwrite-task');
    expect(loaded?.status.state).toBe('failed');
  });
});

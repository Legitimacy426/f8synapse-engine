import type { Task } from '@a2a-js/sdk';
import type { TaskStore } from '@a2a-js/sdk/server';
import type { IExecutionStore, PersistentWorkflowExecution } from '@f8synapse/engine';

/**
 * TaskStore adapter wrapping IExecutionStore for durable A2A task state.
 *
 * A2A task objects are serialized into PersistentWorkflowExecution entries
 * using the key prefix `a2a_task__` to namespace them within the engine store.
 * This ensures A2A task state survives server restarts as long as the same
 * IExecutionStore backend is used (A2A-04).
 */
export class StorageManagerTaskStore implements TaskStore {
  private readonly store: IExecutionStore;

  constructor(store: IExecutionStore) {
    this.store = store;
  }

  /**
   * Saves an A2A Task into IExecutionStore under the key `a2a_task__<taskId>`.
   */
  async save(task: Task): Promise<void> {
    const execution: PersistentWorkflowExecution = {
      id: `a2a_task__${task.id}`,
      workflowId: 'a2a-task',
      status: 'completed',
      startedAt: Date.now(),
      completedAt: Date.now(),
      results: { task },
      variables: {},
      nodeResults: {},
    };
    await this.store.save(execution);
  }

  /**
   * Loads an A2A Task by taskId from IExecutionStore.
   * Returns undefined if the task is not found.
   */
  async load(taskId: string): Promise<Task | undefined> {
    const result = await this.store.load(`a2a_task__${taskId}`);
    if (!result.success || !result.data) {
      return undefined;
    }
    const task = (result.data.results as Record<string, unknown>)?.task;
    return task as Task | undefined;
  }
}

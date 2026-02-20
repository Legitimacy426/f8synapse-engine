import type { WorkflowDefinition } from '../../types/node';

/**
 * Workflow persistence port contract.
 * Abstracts the storage backend for workflow definitions (Convex, filesystem, memory).
 */
export interface IWorkflowStore {
  /**
   * Persists a workflow definition to the backing store.
   * If a workflow with the same name already exists, behaviour is implementation-defined
   * (upsert or error). Callers should treat this as an upsert.
   * @param workflow - The workflow definition to save
   */
  saveWorkflow(workflow: WorkflowDefinition): Promise<void>;

  /**
   * Retrieves a workflow definition by its identifier.
   * @param id - The unique identifier of the workflow
   * @returns Promise resolving to the workflow definition, or undefined if not found
   */
  getWorkflow(id: string): Promise<WorkflowDefinition | undefined>;
}

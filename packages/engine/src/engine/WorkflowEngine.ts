import { WorkflowDefinition, WorkflowExecution } from '../types/node';
import { WorkflowDefinitionV2 } from '../types/workflow-schema';
import { throwIfV1 } from '../utils/v1-migration';
import { UUID } from '../types/common';
import { generateUUID } from '../utils/uuid';
import { logger } from '../utils/logger';
import { createWorkflowLogger } from '../utils/workflowLogger';

// Import new architectural components
import { NodeRegistry } from './NodeRegistry';
import { ExecutionOrchestrator, ExecutionHooks } from './ExecutionOrchestrator';
import { WorkflowValidator } from './WorkflowValidator';
import { TenantContext } from './types';

// Import concurrency and rate-limit managers
import { ConcurrencyManager } from './ConcurrencyManager';
import { RateLimitManager } from './RateLimitManager';

// Import persistence layer
import { PersistentWorkflowExecution, ExecutionCheckpoint, AuditEntry, StorageStats } from '../types/persistence';
import { StorageManager } from '../persistence/StorageManager';

/**
 * WorkflowEngine - Core engine for executing autonomous workflows.
 * This class is designed to be instantiated per-tenant, ensuring complete
 * isolation of execution state, storage, and configurations.
 */
export class WorkflowEngine {
  private readonly nodeRegistry: NodeRegistry;
  private readonly orchestrator: ExecutionOrchestrator;
  private readonly validator: WorkflowValidator;
  private readonly storageManager: StorageManager;
  private readonly tenantContext: TenantContext;
  private readonly concurrencyManager = new ConcurrencyManager();
  private readonly rateLimitManager = new RateLimitManager();

  /**
   * Creates a new WorkflowEngine instance.
   * This constructor is intended to be called from a factory function that
   * provides tenant-specific dependencies.
   *
   * @param dependencies - Tenant-scoped dependencies.
   */
  constructor(dependencies: {
    nodeRegistry: NodeRegistry;
    orchestrator: ExecutionOrchestrator;
    validator: WorkflowValidator;
    storageManager: StorageManager;
    tenantContext: TenantContext;
  }) {
    this.nodeRegistry = dependencies.nodeRegistry;
    this.orchestrator = dependencies.orchestrator;
    this.validator = dependencies.validator;
    this.storageManager = dependencies.storageManager;
    this.tenantContext = dependencies.tenantContext;

    logger.info('WorkflowEngine instance created for tenant', {
      tenantId: this.tenantContext.tenantId,
      storageProvider: this.storageManager.getProvider(),
    });
  }

  /**
   * Exposes the node registry for post-construction plugin registration.
   * Use engine.registry.register(plugin) to add custom node types.
   */
  get registry(): NodeRegistry {
    return this.nodeRegistry;
  }

  /**
   * Exposes the RateLimitManager so AI nodes can check per-minute caps before
   * making provider calls.  Call `engine.getRateLimitManager().checkLimit(tenantId, max)`
   * inside a node implementation.
   */
  getRateLimitManager(): RateLimitManager {
    return this.rateLimitManager;
  }

  /**
   * Executes a workflow definition with durable execution and state management.
   *
   * @param workflowInput - The workflow definition to execute.
   * @param inputs - Optional input variables to override workflow defaults.
   * @param options - Execution options for persistence and recovery.
   * @returns Promise resolving to the completed workflow execution.
   */
  async executeWorkflow(
    workflowInput: WorkflowDefinition | WorkflowDefinitionV2,
    inputs: Record<string, unknown> = {},
    options?: {
      enableCheckpoints?: boolean;
      resumeFromCheckpoint?: UUID;
      waitForCompletion?: boolean;
    }
  ): Promise<WorkflowExecution> {
    // Normalize workflow to internal V2-like structure
    const workflow = this.normalizeWorkflow(workflowInput);

    // Validate inputs against schema if defined
    this.validateInputs(workflow, inputs);

    const executionId = generateUUID();
    const workflowId = generateUUID();

    if (options?.resumeFromCheckpoint) {
      return this.resumeFromCheckpoint(options.resumeFromCheckpoint, workflow, inputs);
    }

    const execution: PersistentWorkflowExecution = {
      id: executionId,
      workflowId,
      status: 'running',
      startedAt: Date.now(),
      currentNode: workflow.startNode,
      results: {},
      variables: {
        ...workflow.variables,
        ...inputs,
        workflow_name: workflow.name,
        workflow_version: workflow.version,
        execution_id: executionId,
        started_at: new Date().toISOString(),
      },
      persistence: {
        lastCheckpoint: Date.now(),
        provider: this.storageManager.getProvider(),
        version: 1,
      },
    };

    // Create user-friendly logger for this execution
    const wfLogger = createWorkflowLogger({
      tenantId: this.tenantContext.tenantId,
      executionId,
      workflowId,
      workflowName: workflow.name,
    });

    // Log workflow start with user-friendly message
    const inputCount = Object.keys(inputs).length;
    wfLogger.workflowStarted(workflow.name, inputCount);

    try {
      await this.persistExecution(execution);

      const enhancedOrchestrator = this.createOrchestratorWithHooks(
        execution,
        options?.enableCheckpoints ?? true
      );

      const runExecution = async () => {
        try {
          await enhancedOrchestrator.executeNode(workflow, execution, workflow.startNode);

          // Determine final status based on execution state and node errors
          if (execution.status === 'running') {
            execution.completedAt = Date.now();
            const duration = execution.completedAt - execution.startedAt;
            const nodeCount = Object.keys(execution.results).length;

            // Check if any nodes had errors
            const hasNodeErrors = execution.nodeErrors && execution.nodeErrors.length > 0;
            const failedNodesCount = hasNodeErrors ? execution.nodeErrors!.length : 0;

            // Also check results for any failed nodes that might not have been tracked
            const failedResults = Object.entries(execution.results)
              .filter(([_, result]) => result && result.success === false);

            if (hasNodeErrors || failedResults.length > 0) {
              execution.status = 'completed_with_errors';

              // Create summary error message
              const errorSummary = this.createErrorSummary(execution, failedResults);
              execution.error = errorSummary;

              wfLogger.workflowCompletedWithErrors(duration, nodeCount, failedNodesCount || failedResults.length);
            } else {
              execution.status = 'completed';
              wfLogger.workflowCompleted(duration, nodeCount);
            }
          }

          await this.updateExecutionState(execution);
          try {
            await this.tenantContext.eventBus?.publish("execution.completed", {
              executionId: execution.id,
              workflowId: execution.workflowId,
              tenantId: this.tenantContext.tenantId,
              status: execution.status,
              completedAt: execution.completedAt,
            });
          } catch (eventBusError) {
            logger.warn("eventBus.publish failed (non-fatal)", {
              tenantId: this.tenantContext.tenantId,
              executionId: execution.id,
              error: eventBusError,
            });
          }
        } catch (error) {
          execution.status = 'failed';
          execution.error = error instanceof Error ? error.message : String(error);
          execution.completedAt = Date.now();
          await this.updateExecutionState(execution);
          try {
            await this.tenantContext.eventBus?.publish("execution.failed", {
              executionId: execution.id,
              workflowId: execution.workflowId,
              tenantId: this.tenantContext.tenantId,
              status: "failed",
              error: execution.error,
              completedAt: execution.completedAt,
            });
          } catch (eventBusError) {
            logger.warn("eventBus.publish failed (non-fatal)", {
              tenantId: this.tenantContext.tenantId,
              executionId: execution.id,
              error: eventBusError,
            });
          }
          wfLogger.workflowFailed(execution.error);
        }
      };

      // Apply per-tenant concurrency gate if maxConcurrentExecutions is configured
      const maxConcurrent = this.tenantContext.rateLimits?.maxConcurrentExecutions;
      const gatedRunExecution = (maxConcurrent != null && isFinite(maxConcurrent))
        ? async () => {
            const sem = this.concurrencyManager.getOrCreate(
              this.tenantContext.tenantId,
              maxConcurrent
            );
            await sem.acquire();
            try {
              await runExecution();
            } finally {
              sem.release();
            }
          }
        : runExecution;

      if (options?.waitForCompletion === false) {
        // Fire and forget - run in background
        gatedRunExecution().catch(err => {
          logger.error('Background workflow execution failed', {
            tenantId: this.tenantContext.tenantId,
            executionId,
            error: err
          });
        });
        // Return the initial running execution state immediately
        return execution;
      } else {
        // Await completion (default behavior)
        await gatedRunExecution();
        return execution;
      }

    } catch (error) {
      // This catch block handles persistence errors or synchronous setup errors
      execution.status = 'failed';
      execution.error = error instanceof Error ? error.message : String(error);
      execution.completedAt = Date.now();
      // Try to update state if persistence succeeded but something else failed
      try { await this.updateExecutionState(execution); } catch { }
      wfLogger.workflowFailed(execution.error);
      return execution;
    }
  }



  /**
   * Retrieves a workflow execution by ID from the tenant's storage.
   *
   * @param executionId - UUID of the execution to retrieve.
   * @returns The workflow execution if found, undefined otherwise.
   */
  async getExecution(executionId: UUID): Promise<WorkflowExecution | undefined> {
    try {
      const store = await this.storageManager.getStore();
      const result = await store.load(executionId);
      if (result.success && result.data) {
        return result.data;
      }
    } catch (error) {
      logger.warn(`Failed to load execution from persistent storage: ${executionId}`, {
        tenantId: this.tenantContext.tenantId,
        error,
      });
    }
    return undefined;
  }

  /**
   * Retrieves a workflow definition by ID.
   * 
   * @param workflowId - ID of the workflow to retrieve.
   * @returns The workflow definition if found, undefined otherwise.
   */
  async getWorkflow(workflowId: string): Promise<WorkflowDefinition | undefined> {
    try {
      const result = await this.storageManager.getWorkflow(workflowId);
      if (result.success && result.data) {
        return result.data;
      }
    } catch (error) {
      logger.warn(`Failed to load workflow from storage: ${workflowId}`, {
        tenantId: this.tenantContext.tenantId,
        error,
      });
    }
    return undefined;
  }

  /**
   * Retrieves all stored workflow executions for the tenant.
   *
   * @returns Array of all workflow executions.
   */
  async getAllExecutions(): Promise<WorkflowExecution[]> {
    try {
      const store = await this.storageManager.getStore();
      const result = await store.list();
      if (result.success && result.data) {
        return result.data;
      }
    } catch (error) {
      logger.warn('Failed to load executions from persistent storage', {
        tenantId: this.tenantContext.tenantId,
        error,
      });
    }
    return [];
  }

  /**
   * Gets a list of all registered node types.
   *
   * @returns Array of node type strings.
   */
  getRegisteredNodeTypes(): string[] {
    return this.nodeRegistry.list();
  }

  /**
   * Validates a workflow definition for structural correctness.
   *
   * @param workflow - Workflow definition to validate.
   * @returns Validation result with boolean status and error messages.
   */
  validateWorkflow(workflow: WorkflowDefinition): { valid: boolean; errors: string[] } {
    return this.validator.validateWorkflow(workflow);
  }

  /**
   * Validates workflow inputs against the defined schema.
   * 
   * @param workflow - The workflow definition containing input schema.
   * @param inputs - The actual inputs provided for execution.
   * @throws Error if validation fails.
   */
  private validateInputs(workflow: WorkflowDefinition, inputs: Record<string, unknown>): void {
    if (!workflow.inputs) return;

    const errors: string[] = [];

    for (const [key, schema] of Object.entries(workflow.inputs)) {
      let value = inputs[key];

      // Apply default if value is missing
      if (value === undefined && schema.default !== undefined) {
        value = schema.default;
        inputs[key] = value;
      }

      // Check required fields
      if (schema.required && (value === undefined || value === null)) {
        errors.push(`Missing required input: ${key}`);
        continue;
      }

      // Skip type check if value is undefined (and not required)
      if (value === undefined) continue;

      // Type checking
      switch (schema.type) {
        case 'string':
          if (typeof value !== 'string') errors.push(`Input '${key}' must be a string`);
          break;
        case 'number':
          if (typeof value !== 'number' || isNaN(value)) errors.push(`Input '${key}' must be a number`);
          break;
        case 'boolean':
          if (typeof value !== 'boolean') errors.push(`Input '${key}' must be a boolean`);
          break;
        case 'object':
          if (typeof value !== 'object' || Array.isArray(value)) errors.push(`Input '${key}' must be an object`);
          break;
        case 'array':
          if (!Array.isArray(value)) errors.push(`Input '${key}' must be an array`);
          break;
      }
    }

    if (errors.length > 0) {
      throw new Error(`Input validation failed: ${errors.join(', ')}`);
    }
  }


  // ========================================
  // ERROR SUMMARY HELPERS
  // ========================================

  /**
   * Creates a human-readable error summary from execution errors
   *
   * @param execution - The workflow execution with errors
   * @param failedResults - Array of [nodeId, result] tuples for failed nodes
   * @returns A summary string describing all errors
   * @private
   */
  private createErrorSummary(
    execution: PersistentWorkflowExecution,
    failedResults: [string, any][]
  ): string {
    const errors: string[] = [];

    // Add errors from nodeErrors array
    if (execution.nodeErrors && execution.nodeErrors.length > 0) {
      for (const nodeError of execution.nodeErrors) {
        const categoryInfo = nodeError.category ? ` [${nodeError.category}]` : '';
        errors.push(`Node '${nodeError.nodeId}' (${nodeError.nodeType})${categoryInfo}: ${nodeError.error}`);
      }
    }

    // Add errors from failed results not already tracked
    for (const [nodeId, result] of failedResults) {
      // Skip if already tracked in nodeErrors
      if (execution.nodeErrors?.some(ne => ne.nodeId === nodeId)) {
        continue;
      }
      const errorMsg = result.error || 'Unknown error';
      errors.push(`Node '${nodeId}': ${errorMsg}`);
    }

    if (errors.length === 0) {
      return 'Unknown errors occurred during workflow execution';
    }

    if (errors.length === 1) {
      return errors[0];
    }

    return `${errors.length} node(s) failed:\n• ${errors.join('\n• ')}`;
  }

  // ========================================
  // PERSISTENCE AND CHECKPOINT METHODS
  // ========================================

  /**
   * Persists a workflow execution to storage.
   * 
   * This is a critical operation for the initial execution state.
   * Failure to persist means the execution cannot be recovered, so we throw
   * to fail fast and prevent data loss.
   * 
   * @param execution - Execution to persist
   * @throws Error if persistence fails
   * @private
   */
  private async persistExecution(execution: PersistentWorkflowExecution): Promise<void> {
    try {
      const store = await this.storageManager.getStore();
      const result = await store.save(execution);

      if (!result.success) {
        const errorMsg = `Failed to persist execution: ${execution.id} - ${result.error}`;
        logger.error(errorMsg, {
          tenantId: this.tenantContext.tenantId,
          executionId: execution.id,
          error: result.error,
        });
        // Fail fast: if we can't save the initial state, don't continue
        throw new Error(errorMsg);
      }

      logger.debug(`Execution persisted successfully: ${execution.id}`, {
        tenantId: this.tenantContext.tenantId,
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logger.error(`Error persisting execution: ${execution.id}`, {
        tenantId: this.tenantContext.tenantId,
        error: errorMsg,
      });
      // Re-throw to ensure execution doesn't continue without persistence
      throw new Error(`Persistence error: ${errorMsg}`);
    }
  }

  /**
   * Updates the execution state in storage.
   * 
   * For state updates during execution, we use a more resilient strategy:
   * - Log errors but don't fail the workflow
   * - Allow execution to continue with in-memory state
   * - The execution can still complete successfully
   * 
   * This is a trade-off: we prioritize workflow completion over perfect
   * persistence. Critical state (initial and final) uses stricter error handling.
   * 
   * @param execution - Execution to update
   * @private
   */
  private async updateExecutionState(execution: PersistentWorkflowExecution): Promise<void> {
    try {
      const store = await this.storageManager.getStore();
      const result = await store.update(execution.id, execution);

      if (!result.success) {
        logger.warn(`Failed to update execution state: ${execution.id}`, {
          tenantId: this.tenantContext.tenantId,
          error: result.error,
          status: execution.status,
          currentNode: execution.currentNode,
        });

        // For final states (completed/completed_with_errors/failed), we want to ensure persistence
        if (execution.status === 'completed' || execution.status === 'completed_with_errors' || execution.status === 'failed') {
          // Retry once for final states
          logger.info(`Retrying persistence for final state: ${execution.status}`);
          const retryResult = await store.update(execution.id, execution);

          if (!retryResult.success) {
            const errorMsg = `Final state persistence failed after retry: ${execution.id} - ${retryResult.error}`;
            logger.error(errorMsg, {
              tenantId: this.tenantContext.tenantId,
              error: retryResult.error,
              status: execution.status,
            });
            // CRITICAL: Throw here to ensure we don't silently lose the final state
            throw new Error(errorMsg);
          }
        }
      } else {
        logger.debug(`Execution state updated: ${execution.id}`, {
          status: execution.status,
          currentNode: execution.currentNode,
        });
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      logger.error(`Error updating execution state: ${execution.id}`, {
        tenantId: this.tenantContext.tenantId,
        error: errorMsg,
        status: execution.status,
      });

      // For final states, we still want to attempt recovery
      if (execution.status === 'completed' || execution.status === 'completed_with_errors' || execution.status === 'failed') {
        logger.warn(`Final state may not be persisted for execution: ${execution.id}`);
      }
    }
  }

  private async createCheckpoint(execution: PersistentWorkflowExecution, nodeId: string): Promise<void> {
    try {
      const checkpoint: ExecutionCheckpoint = {
        id: generateUUID(),
        executionId: execution.id,
        nodeId,
        timestamp: Date.now(),
        state: {
          currentNode: execution.currentNode,
          variables: { ...execution.variables },
          results: { ...execution.results },
          status: execution.status,
        },
        metadata: {
          duration: execution.startedAt ? Date.now() - execution.startedAt : 0,
          labels: {
            workflow_name: execution.variables.workflow_name as string,
            node_type: nodeId,
          },
        },
      };

      const store = await this.storageManager.getStore();
      const result = await store.saveCheckpoint(checkpoint);

      if (result.success && execution.persistence) {
        execution.persistence.lastCheckpoint = Date.now();
        execution.persistence.version = (execution.persistence.version || 0) + 1;
      } else if (!result.success) {
        logger.warn(`Failed to create checkpoint: ${execution.id}`, { error: result.error });
      }
    } catch (error) {
      logger.error(`Error creating checkpoint for execution: ${execution.id}`, { error });
    }
  }

  private async resumeFromCheckpoint(
    checkpointId: UUID,
    workflow: WorkflowDefinition,
    inputs: Record<string, unknown>
  ): Promise<WorkflowExecution> {
    try {
      const store = await this.storageManager.getStore();
      const checkpointsResult = await store.getCheckpoints(undefined, checkpointId);

      if (!checkpointsResult.success || !checkpointsResult.data || checkpointsResult.data.length === 0) {
        throw new Error(`Checkpoint not found: ${checkpointId}`);
      }

      const targetCheckpoint = checkpointsResult.data[0];
      const originalExecutionId = targetCheckpoint.executionId;

      const originalExecution = await this.getExecution(originalExecutionId);
      if (!originalExecution) {
        throw new Error(`Original execution not found for checkpoint: ${originalExecutionId}`);
      }

      const resumedExecution: PersistentWorkflowExecution = {
        ...(originalExecution as PersistentWorkflowExecution),
        id: generateUUID(),
        startedAt: Date.now(),
        currentNode: targetCheckpoint.state.currentNode,
        variables: {
          ...targetCheckpoint.state.variables,
          ...inputs,
          resumed_from_checkpoint: checkpointId,
          resumed_at: new Date().toISOString(),
        },
        results: { ...targetCheckpoint.state.results },
        status: 'running',
        completedAt: undefined,
        error: undefined,
        persistence: {
          ...(originalExecution as PersistentWorkflowExecution).persistence,
          lastCheckpoint: Date.now(),
          version: 1,
        },
      };

      await this.persistExecution(resumedExecution);

      const enhancedOrchestrator = this.createOrchestratorWithHooks(resumedExecution, true);
      await enhancedOrchestrator.executeNode(workflow, resumedExecution, resumedExecution.currentNode || workflow.startNode);

      // Determine final status based on execution results — do NOT unconditionally
      // set 'completed', as the execution may have finished with errors or failures.
      resumedExecution.completedAt = Date.now();

      if (resumedExecution.status === 'failed') {
        // Orchestrator explicitly marked this as failed — preserve that status
      } else if (resumedExecution.nodeErrors && resumedExecution.nodeErrors.length > 0) {
        // Node-level errors accumulated during execution
        resumedExecution.status = 'completed_with_errors';
      } else {
        // Check results for any failed nodes not tracked in nodeErrors
        const failedResults = Object.entries(resumedExecution.results)
          .filter(([_, result]) => result && result.success === false);
        if (failedResults.length > 0) {
          resumedExecution.status = 'completed_with_errors';
        } else {
          resumedExecution.status = 'completed';
        }
      }

      await this.updateExecutionState(resumedExecution);
      try {
        await this.tenantContext.eventBus?.publish("execution.completed", {
          executionId: resumedExecution.id,
          workflowId: resumedExecution.workflowId,
          tenantId: this.tenantContext.tenantId,
          status: resumedExecution.status, // Uses actual final status, not hardcoded
          completedAt: resumedExecution.completedAt,
        });
      } catch (eventBusError) {
        logger.warn("eventBus.publish failed (non-fatal)", {
          tenantId: this.tenantContext.tenantId,
          executionId: resumedExecution.id,
          error: eventBusError,
        });
      }

      return resumedExecution;
    } catch (error) {
      logger.error(`Failed to resume from checkpoint: ${checkpointId}`, { error });
      throw error;
    }
  }

  /**
   * Creates an orchestrator with checkpoint and state-update hooks.
   *
   * Uses the typed ExecutionHooks API instead of monkey-patching executeNode,
   * ensuring proper encapsulation, TypeScript type safety, and testability.
   * The shared CircuitBreakerRegistry is passed via the public getter so circuit
   * breaker state is not reset on every node execution.
   *
   * @param execution - Persistent execution context for checkpoint/state hooks
   * @param enableCheckpoints - Whether to create checkpoints before each node
   * @returns Orchestrator configured with beforeNode/afterNode hooks
   * @private
   */
  private createOrchestratorWithHooks(
    execution: PersistentWorkflowExecution,
    enableCheckpoints: boolean
  ): ExecutionOrchestrator {
    const hooks: ExecutionHooks = {
      beforeNode: async (_workflow, _exec, nodeId) => {
        if (enableCheckpoints && nodeId) {
          await this.createCheckpoint(execution, nodeId);
        }
      },
      afterNode: async (_workflow, _exec, _nodeId) => {
        await this.updateExecutionState(execution);
      },
    };

    return new ExecutionOrchestrator(
      this.nodeRegistry,
      this.orchestrator.getCircuitBreakerRegistry(),
      this.tenantContext,
      hooks
    );
  }

  async getExecutionCheckpoints(executionId: UUID): Promise<ExecutionCheckpoint[]> {
    try {
      const store = await this.storageManager.getStore();
      const result = await store.getCheckpoints(executionId);
      return result.success && result.data ? result.data : [];
    } catch (error) {
      logger.error(`Error getting checkpoints for execution: ${executionId}`, { error });
      return [];
    }
  }

  async getExecutionAuditTrail(executionId: UUID): Promise<AuditEntry[]> {
    try {
      const store = await this.storageManager.getStore();
      const result = await store.getAuditTrail(executionId);
      return result.success && result.data ? result.data : [];
    } catch (error) {
      logger.error(`Error getting audit trail for execution: ${executionId}`, { error });
      return [];
    }
  }

  async getStorageStats(): Promise<StorageStats | { error: string }> {
    try {
      const result = await this.storageManager.getStats();
      return result.success && result.data ? result.data : { error: result.error ?? 'Unknown error' };
    } catch (error) {
      logger.error('Error getting storage stats', { error });
      return { error: String(error) };
    }
  }

  async close(): Promise<void> {
    await this.storageManager.close();
    logger.info('WorkflowEngine closed for tenant', {
      tenantId: this.tenantContext.tenantId,
    });
  }

  /**
   * Normalizes a workflow definition to the internal structure.
   *
   * Calls throwIfV1() first to provide a clear migration error for V1 workflows
   * rather than silently converting them. Only V2 workflows are accepted.
   *
   * @param workflow - The input workflow definition.
   * @returns The normalized WorkflowDefinition.
   * @throws V1MigrationError if input is a V1 workflow
   */
  private normalizeWorkflow(workflow: unknown): WorkflowDefinition {
    // Guard: reject V1 workflows with a clear migration error
    throwIfV1(workflow);

    const wf = workflow as WorkflowDefinitionV2 | WorkflowDefinition;

    // Map V2 external schema ('start') to internal WorkflowDefinition ('startNode')
    return {
      ...wf,
      version: '2.0',
      startNode: (wf as WorkflowDefinition).startNode || (wf as WorkflowDefinitionV2).start,
      nodes: wf.nodes,
    } as WorkflowDefinition;
  }
}

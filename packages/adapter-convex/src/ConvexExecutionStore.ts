/**
 * Convex Execution Store - Production-Ready Persistent Workflow Storage
 *
 * Implements IExecutionStore using Convex database for durable, scalable
 * workflow execution persistence. Provides ACID transactions and real-time
 * synchronization across multiple instances.
 */

import type { WorkflowDefinition } from '@f8synapse/engine';
import type { UUID } from '@f8synapse/engine';
import type {
  IExecutionStore,
  PersistentWorkflowExecution,
  ExecutionCheckpoint,
  AuditEntry,
  ExecutionFilters,
  StorageOperationResult,
  BatchOperation,
  StorageStats,
  StorageConfig,
} from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

/**
 * Convex-based execution store for production-grade persistence
 *
 * Features:
 * - ACID transactions for data consistency
 * - Real-time synchronization across instances
 * - Automatic scaling and backup
 * - Multi-tenant data isolation
 * - Optimized queries for AI workflow patterns
 */
export class ConvexExecutionStore implements IExecutionStore {
  private initialized = false;
  private stats = {
    operations: 0,
    totalLatency: 0,
    errors: 0,
    startTime: Date.now()
  };

  constructor(
    private tenantId: string,
    private client: unknown, // ConvexHttpClient injected by the consuming app
    private api: unknown,    // Generated API reference injected by the consuming app
    private config?: Partial<StorageConfig> | undefined
  ) {}

  /**
   * Initializes the Convex store
   */
  async initialize(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      // Test connection by attempting a simple query
      await (this.client as { query: (fn: unknown, args: unknown) => Promise<unknown> }).query(
        (this.api as { executions: { testConnection: unknown } }).executions.testConnection,
        { tenantId: this.tenantId }
      );
      this.initialized = true;

      logger.info('ConvexExecutionStore initialized', {
        tenantId: this.tenantId,
        provider: 'convex'
      });

      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Saves a workflow execution to Convex
   */
  async save(execution: PersistentWorkflowExecution): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      // Add persistence metadata
      const persistentExecution: PersistentWorkflowExecution = {
        ...execution,
        persistence: {
          lastCheckpoint: Date.now(),
          provider: 'convex',
          version: 1,
          ...execution.persistence
        }
      };

      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<unknown> };
      const api = this.api as { executions: { save: unknown } };
      const id = await client.mutation(api.executions.save, {
        execution: persistentExecution,
        tenantId: this.tenantId
      });

      // Add initial audit entry
      await this.addAuditEntry({
        id: this.generateId(),
        executionId: execution.id,
        timestamp: Date.now(),
        eventType: 'execution_started',
        details: {
          after: { status: execution.status },
          metadata: {
            provider: 'convex',
            tenantId: this.tenantId,
            convexId: id
          }
        }
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      logger.debug('Execution saved to Convex', {
        executionId: execution.id,
        workflowId: execution.workflowId,
        tenantId: this.tenantId,
        convexId: id,
        duration
      });

      return {
        success: true,
        metadata: {
          duration,
          provider: 'convex',
          details: { convexId: id }
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Updates an existing workflow execution in Convex
   */
  async update(executionId: UUID, updates: Partial<PersistentWorkflowExecution>): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      // Load existing execution for audit trail
      const existingResult = await this.load(executionId);
      if (!existingResult.success || !existingResult.data) {
        return {
          success: false,
          error: `Execution not found: ${executionId} for tenant: ${this.tenantId}`,
          metadata: {
            duration: Date.now() - startTime,
            provider: 'convex'
          }
        };
      }

      const existing = existingResult.data;
      const updatedExecution = {
        ...existing,
        ...updates,
        persistence: {
          ...existing.persistence,
          lastCheckpoint: Date.now(),
          version: (existing.persistence?.version ?? 0) + 1
        }
      };

      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<unknown> };
      const api = this.api as { executions: { update: unknown } };
      await client.mutation(api.executions.update, {
        executionId,
        updates: updatedExecution,
        tenantId: this.tenantId
      });

      // Add audit entry for update
      await this.addAuditEntry({
        id: this.generateId(),
        executionId,
        timestamp: Date.now(),
        eventType: updates.status ? (
          updates.status === 'completed' ? 'execution_completed' :
            updates.status === 'failed' ? 'execution_failed' :
              'node_executed'
        ) : 'node_executed',
        details: {
          before: { status: existing.status },
          after: { status: updatedExecution.status },
          metadata: updates
        }
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Loads a workflow execution from Convex by ID
   */
  async load(executionId: UUID): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>> {
    const startTime = Date.now();

    try {
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<PersistentWorkflowExecution | null> };
      const api = this.api as { executions: { load: unknown } };
      const execution = await client.query(api.executions.load, {
        executionId,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: execution || undefined,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Lists workflow executions with optional filtering
   */
  async list(filters?: ExecutionFilters): Promise<StorageOperationResult<PersistentWorkflowExecution[]>> {
    const startTime = Date.now();

    try {
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<PersistentWorkflowExecution[]> };
      const api = this.api as { executions: { list: unknown } };
      const executions = await client.query(api.executions.list, {
        tenantId: this.tenantId,
        filters: filters || {}
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: executions,
        metadata: {
          duration,
          provider: 'convex',
          details: {
            tenantId: this.tenantId,
            filteredCount: executions.length
          }
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Saves a workflow definition to Convex
   */
  async saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      const wfAny = workflow as unknown as { id?: string };
      const id = wfAny.id;

      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<unknown> };
      const api = this.api as { workflows: { update: unknown; create: unknown } };

      if (id) {
        await client.mutation(api.workflows.update, {
          id: id as string, // Convex ID typed as string for engine portability
          tenantId: this.tenantId,
          workflow
        });
      } else {
        await client.mutation(api.workflows.create, {
          tenantId: this.tenantId,
          workflow
        });
      }

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Loads a workflow definition from Convex by ID or name
   *
   * This method supports multiple lookup strategies:
   * 1. By Convex document ID (for direct references)
   * 2. By workflow name (for user-friendly subworkflow references)
   * 3. By internal workflow id field (for compatibility)
   */
  async getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>> {
    const startTime = Date.now();

    try {
      // Use the new getByIdOrName query that supports multiple lookup strategies
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<{ workflow: WorkflowDefinition; _id: string } | null> };
      const api = this.api as { workflows: { getByIdOrName: unknown } };
      const result = await client.query(api.workflows.getByIdOrName, {
        identifier: workflowId,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      const workflow = result ? result.workflow : undefined;
      if (workflow && result) {
        // Attach the Convex document ID for reference
        (workflow as unknown as { id: string; _convexId: string }).id = result._id;
        (workflow as unknown as { id: string; _convexId: string })._convexId = result._id;
      }

      if (!workflow) {
        logger.debug('Workflow not found', {
          identifier: workflowId,
          tenantId: this.tenantId,
          duration
        });
      }

      return {
        success: true,
        data: workflow,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      logger.warn('Error loading workflow from Convex', {
        identifier: workflowId,
        tenantId: this.tenantId,
        error: error instanceof Error ? error.message : String(error)
      });
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Deletes a workflow execution from Convex
   */
  async delete(executionId: UUID): Promise<StorageOperationResult<boolean>> {
    const startTime = Date.now();

    try {
      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<boolean> };
      const api = this.api as { executions: { deleteExecution: unknown } };
      const deleted = await client.mutation(api.executions.deleteExecution, {
        executionId,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: deleted,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Saves a checkpoint for execution recovery
   */
  async saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<unknown> };
      const api = this.api as { executions: { saveCheckpoint: unknown } };
      await client.mutation(api.executions.saveCheckpoint, {
        checkpoint,
        tenantId: this.tenantId
      });

      // Add audit entry
      await this.addAuditEntry({
        id: this.generateId(),
        executionId: checkpoint.executionId,
        timestamp: Date.now(),
        eventType: 'checkpoint_created',
        nodeId: checkpoint.nodeId,
        details: {
          after: { checkpointId: checkpoint.id },
          metadata: { nodeId: checkpoint.nodeId }
        }
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Retrieves checkpoints
   */
  async getCheckpoints(executionId?: UUID, checkpointId?: UUID): Promise<StorageOperationResult<ExecutionCheckpoint[]>> {
    const startTime = Date.now();

    try {
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<ExecutionCheckpoint[]> };
      const api = this.api as { executions: { getCheckpoints: unknown } };
      const checkpoints = await client.query(api.executions.getCheckpoints, {
        executionId,
        checkpointId,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: checkpoints,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Adds an audit entry for execution tracking
   */
  async addAuditEntry(entry: AuditEntry): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<unknown> };
      const api = this.api as { executions: { addAuditEntry: unknown } };
      await client.mutation(api.executions.addAuditEntry, {
        entry,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Retrieves audit trail for an execution
   */
  async getAuditTrail(executionId: UUID): Promise<StorageOperationResult<AuditEntry[]>> {
    const startTime = Date.now();

    try {
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<AuditEntry[]> };
      const api = this.api as { executions: { getAuditTrail: unknown } };
      const auditTrail = await client.query(api.executions.getAuditTrail, {
        executionId,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: auditTrail,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Performs batch operations efficiently in Convex
   */
  async batch(operations: BatchOperation[]): Promise<StorageOperationResult<StorageOperationResult[]>> {
    const startTime = Date.now();

    try {
      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<StorageOperationResult[]> };
      const api = this.api as { executions: { batch: unknown } };
      const results = await client.mutation(api.executions.batch, {
        operations,
        tenantId: this.tenantId
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: results,
        metadata: {
          duration,
          provider: 'convex',
          details: {
            operationCount: operations.length
          }
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Gets storage statistics for monitoring
   */
  async getStats(): Promise<StorageOperationResult<StorageStats>> {
    const startTime = Date.now();

    try {
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<{ totalExecutions: number; storageSize: number }> };
      const api = this.api as { executions: { getStats: unknown } };
      const convexStats = await client.query(api.executions.getStats, {
        tenantId: this.tenantId
      });

      // Combine Convex stats with local metrics
      const now = Date.now();
      const uptime = now - this.stats.startTime;
      const avgLatency = this.stats.operations > 0 ? this.stats.totalLatency / this.stats.operations : 0;
      const operationsPerSecond = this.stats.operations > 0 ? (this.stats.operations / (uptime / 1000)) : 0;
      const errorRate = this.stats.operations > 0 ? (this.stats.errors / this.stats.operations) * 100 : 0;

      const stats: StorageStats = {
        provider: 'convex',
        connected: this.initialized,
        totalExecutions: convexStats.totalExecutions,
        storageSize: convexStats.storageSize,
        performance: {
          avgLatency,
          operationsPerSecond,
          errorRate
        }
      };

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: stats,
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Performs cleanup based on retention policy
   */
  async cleanup(): Promise<StorageOperationResult<{ deletedCount: number }>> {
    const startTime = Date.now();

    try {
      const client = this.client as { mutation: (fn: unknown, args: unknown) => Promise<{ deletedCount: number }> };
      const api = this.api as { executions: { cleanup: unknown } };
      const result = await client.mutation(api.executions.cleanup, {
        tenantId: this.tenantId,
        retention: this.config?.retention
      });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      logger.info('Convex store cleanup completed', {
        deletedCount: result.deletedCount,
        tenantId: this.tenantId
      });

      return {
        success: true,
        data: { deletedCount: result.deletedCount },
        metadata: {
          duration,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Closes the Convex store connection
   */
  async close(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      this.initialized = false;
      // Convex client doesn't require explicit closing

      logger.info('ConvexExecutionStore closed', {
        tenantId: this.tenantId,
        totalOperations: this.stats.operations
      });

      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'convex'
        }
      };
    }
  }

  /**
   * Generates a UUID for internal use
   */
  private generateId(): UUID {
    return crypto.randomUUID() as UUID;
  }

  /**
   * Records operation metrics
   */
  private recordOperation(duration: number): void {
    this.stats.operations++;
    this.stats.totalLatency += duration;
  }

  /**
   * Records error metrics
   */
  private recordError(): void {
    this.stats.errors++;
  }
}

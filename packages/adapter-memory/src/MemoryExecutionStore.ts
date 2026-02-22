/**
 * Production-ready in-memory IExecutionStore implementation.
 *
 * Suitable for: development, testing, and single-process deployments.
 * Data is ephemeral — all state is lost when the process exits.
 *
 * For durable persistence across restarts or multiple instances, use:
 *   - @f8synapse/adapter-convex (ConvexExecutionStore) — serverless, real-time sync
 *   - PostgreSQL adapter — SQL-based durable storage
 *   - Redis adapter — fast key-value durable storage
 *
 * Multi-tenant: Operations are scoped by the optional tenantId parameter.
 * When tenantId is omitted, the default 'single' tenant bucket is used.
 */

import type { UUID } from '@f8synapse/engine';
import type { WorkflowDefinition } from '@f8synapse/engine';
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
 * In-Memory Execution Store - AI-Native Workflow Persistence
 *
 * Maintains existing behavior while providing the full IExecutionStore interface.
 * Designed for AI-generated workflows that need fast, ephemeral state management.
 *
 * Following VISION.md principles:
 * - Deterministic: Predictable in-memory operations with immediate consistency
 * - AI-Native: Optimized for AI workflow patterns with fast read/write access
 * - Service Agnostic: Pure memory storage with no external dependencies
 * - Composable: Implements universal IExecutionStore interface
 *
 * Perfect for:
 * - Development and testing environments
 * - Single-instance deployments
 * - Fast prototyping of AI workflows
 * - Scenarios where persistence beyond process lifetime is not required
 *
 * @example
 * ```typescript
 * const store = new MemoryExecutionStore();
 * await store.initialize();
 * await store.save(execution);
 * ```
 */
export class MemoryExecutionStore implements IExecutionStore {
  // Multi-tenant storage: tenantId -> executionId -> data
  private executions = new Map<string, Map<UUID, PersistentWorkflowExecution>>();
  private checkpoints = new Map<string, Map<UUID, ExecutionCheckpoint[]>>();
  private auditTrails = new Map<string, Map<UUID, AuditEntry[]>>();
  private workflows = new Map<string, Map<string, WorkflowDefinition>>();
  private initialized = false;
  private stats = {
    operations: 0,
    totalLatency: 0,
    errors: 0,
    startTime: Date.now()
  };

  constructor(private config?: Partial<StorageConfig> | undefined) { }

  /**
   * Gets or creates the execution map for a tenant
   */
  private getTenantExecutions(tenantId: string = 'single'): Map<UUID, PersistentWorkflowExecution> {
    if (!this.executions.has(tenantId)) {
      this.executions.set(tenantId, new Map());
    }
    return this.executions.get(tenantId)!;
  }

  /**
   * Gets or creates the checkpoints map for a tenant
   */
  private getTenantCheckpoints(tenantId: string = 'single'): Map<UUID, ExecutionCheckpoint[]> {
    if (!this.checkpoints.has(tenantId)) {
      this.checkpoints.set(tenantId, new Map());
    }
    return this.checkpoints.get(tenantId)!;
  }

  /**
   * Gets or creates the audit trails map for a tenant
   */
  private getTenantAuditTrails(tenantId: string = 'single'): Map<UUID, AuditEntry[]> {
    if (!this.auditTrails.has(tenantId)) {
      this.auditTrails.set(tenantId, new Map());
    }
    return this.auditTrails.get(tenantId)!;
  }

  /**
   * Gets or creates the workflows map for a tenant
   */
  private getTenantWorkflows(tenantId: string = 'single'): Map<string, WorkflowDefinition> {
    if (!this.workflows.has(tenantId)) {
      this.workflows.set(tenantId, new Map());
    }
    return this.workflows.get(tenantId)!;
  }

  /**
   * Initializes the in-memory store
   * Always succeeds immediately for memory storage
   */
  async initialize(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      this.initialized = true;

      logger.info('MemoryExecutionStore initialized', {
        provider: 'memory',
        retentionPolicy: this.config?.retention
      });

      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Saves a workflow execution to memory
   * Immediate consistency with no I/O overhead
   * @param execution - The execution to save
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async save(execution: PersistentWorkflowExecution, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      // Add persistence metadata
      const persistentExecution: PersistentWorkflowExecution = {
        ...execution,
        persistence: {
          lastCheckpoint: Date.now(),
          provider: 'memory',
          version: 1,
          ...execution.persistence
        }
      };

      const tenantExecutions = this.getTenantExecutions(tenant);
      const tenantCheckpoints = this.getTenantCheckpoints(tenant);
      const tenantAuditTrails = this.getTenantAuditTrails(tenant);

      tenantExecutions.set(execution.id, persistentExecution);

      // Initialize checkpoint and audit trail arrays
      if (!tenantCheckpoints.has(execution.id)) {
        tenantCheckpoints.set(execution.id, []);
      }
      if (!tenantAuditTrails.has(execution.id)) {
        tenantAuditTrails.set(execution.id, []);
      }

      // Add audit entry for execution save
      await this.addAuditEntry({
        id: this.generateId(),
        executionId: execution.id,
        timestamp: Date.now(),
        eventType: 'execution_started',
        details: {
          after: { status: execution.status },
          metadata: { provider: 'memory', tenantId: tenant }
        }
      }, tenant);

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      logger.debug('Execution saved to memory', {
        executionId: execution.id,
        workflowId: execution.workflowId,
        tenantId: tenant,
        duration
      });

      return {
        success: true,
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Updates an existing workflow execution in memory
   * @param executionId - The execution ID to update
   * @param updates - Partial execution data to update
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async update(executionId: UUID, updates: Partial<PersistentWorkflowExecution>, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantExecutions = this.getTenantExecutions(tenant);
      const existing = tenantExecutions.get(executionId);
      if (!existing) {
        return {
          success: false,
          error: `Execution not found: ${executionId} for tenant: ${tenant}`,
          metadata: {
            duration: Date.now() - startTime,
            provider: 'memory'
          }
        };
      }

      const before = { ...existing };
      const updated: PersistentWorkflowExecution = {
        ...existing,
        ...updates,
        persistence: {
          ...existing.persistence,
          lastCheckpoint: Date.now(),
          version: (existing.persistence?.version ?? 0) + 1
        }
      };

      tenantExecutions.set(executionId, updated);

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
          before: { status: before.status },
          after: { status: updated.status },
          metadata: updates
        }
      }, tenant);

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Loads a workflow execution from memory by ID
   * @param executionId - The execution ID to load
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async load(executionId: UUID, tenantId?: string): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantExecutions = this.getTenantExecutions(tenant);
      const execution = tenantExecutions.get(executionId);
      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: execution ? { ...execution } : undefined, // Return copy to prevent mutations
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Lists workflow executions with optional filtering
   * AI-optimized for efficient querying of execution patterns
   * @param filters - Optional filters to apply
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async list(filters?: ExecutionFilters, tenantId?: string): Promise<StorageOperationResult<PersistentWorkflowExecution[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantExecutions = this.getTenantExecutions(tenant);
      let executions = Array.from(tenantExecutions.values());

      // Apply filters
      if (filters) {
        if (filters.workflowId) {
          executions = executions.filter(e => e.workflowId === filters.workflowId);
        }

        if (filters.status) {
          const statusArray = Array.isArray(filters.status) ? filters.status : [filters.status];
          executions = executions.filter(e => statusArray.includes(e.status));
        }

        if (filters.dateRange) {
          executions = executions.filter(e => {
            const startedAt = new Date(e.startedAt);
            if (filters.dateRange!.from && startedAt < filters.dateRange!.from) return false;
            if (filters.dateRange!.to && startedAt > filters.dateRange!.to) return false;
            return true;
          });
        }

        if (filters.search) {
          const searchTerm = filters.search.toLowerCase();
          executions = executions.filter(e =>
            (e.variables.workflow_name as string)?.toLowerCase().includes(searchTerm)
          );
        }

        // Apply sorting
        if (filters.sort) {
          executions.sort((a, b) => {
            let aVal: unknown, bVal: unknown;

            switch (filters.sort!.field) {
              case 'startedAt':
                aVal = a.startedAt;
                bVal = b.startedAt;
                break;
              case 'completedAt':
                aVal = a.completedAt ?? 0;
                bVal = b.completedAt ?? 0;
                break;
              case 'workflowId':
                aVal = a.workflowId;
                bVal = b.workflowId;
                break;
              case 'status':
                aVal = a.status;
                bVal = b.status;
                break;
              default:
                return 0;
            }

            const direction = filters.sort!.direction === 'desc' ? -1 : 1;
            const sortA = aVal as string | number;
            const sortB = bVal as string | number;
            return (sortA > sortB ? 1 : sortA < sortB ? -1 : 0) * direction;
          });
        }

        // Apply pagination
        if (filters.pagination) {
          const { offset, limit } = filters.pagination;
          executions = executions.slice(offset, offset + limit);
        }
      }

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: executions.map(e => ({ ...e })), // Return copies
        metadata: {
          duration,
          provider: 'memory',
          details: {
            tenantId: tenant,
            totalCount: tenantExecutions.size,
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
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Deletes a workflow execution from memory
   * @param executionId - The execution ID to delete
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async delete(executionId: UUID, tenantId?: string): Promise<StorageOperationResult<boolean>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantExecutions = this.getTenantExecutions(tenant);
      const tenantCheckpoints = this.getTenantCheckpoints(tenant);
      const tenantAuditTrails = this.getTenantAuditTrails(tenant);

      const deleted = tenantExecutions.delete(executionId);

      // Clean up associated data
      tenantCheckpoints.delete(executionId);
      tenantAuditTrails.delete(executionId);

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: deleted,
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Saves a checkpoint for execution recovery
   * @param checkpoint - The checkpoint to save
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async saveCheckpoint(checkpoint: ExecutionCheckpoint, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantCheckpoints = this.getTenantCheckpoints(tenant);

      if (!tenantCheckpoints.has(checkpoint.executionId)) {
        tenantCheckpoints.set(checkpoint.executionId, []);
      }

      const checkpoints = tenantCheckpoints.get(checkpoint.executionId)!;
      checkpoints.push({ ...checkpoint });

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
      }, tenant);

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Retrieves checkpoints.
   * @param executionId - Optional execution ID.
   * @param checkpointId - Optional checkpoint ID.
   * @param tenantId - Optional tenant ID.
   */
  async getCheckpoints(executionId?: UUID, checkpointId?: UUID, tenantId?: string): Promise<StorageOperationResult<ExecutionCheckpoint[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const tenantCheckpoints = this.getTenantCheckpoints(tenant);
      let checkpoints: ExecutionCheckpoint[] = [];

      if (checkpointId) {
        // Find the specific checkpoint across all executions for the tenant
        for (const execCheckpoints of tenantCheckpoints.values()) {
          const found = execCheckpoints.find(c => c.id === checkpointId);
          if (found) {
            checkpoints.push(found);
            break;
          }
        }
      } else if (executionId) {
        // Get all checkpoints for a specific execution
        checkpoints = tenantCheckpoints.get(executionId) || [];
      }

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: checkpoints.map(c => ({ ...c })), // Return copies
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Adds an audit entry for execution tracking
   * @param entry - The audit entry to add
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async addAuditEntry(entry: AuditEntry, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantAuditTrails = this.getTenantAuditTrails(tenant);

      if (!tenantAuditTrails.has(entry.executionId)) {
        tenantAuditTrails.set(entry.executionId, []);
      }

      const auditTrail = tenantAuditTrails.get(entry.executionId)!;
      auditTrail.push({ ...entry });

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Retrieves audit trail for an execution
   * @param executionId - The execution ID to get audit trail for
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async getAuditTrail(executionId: UUID, tenantId?: string): Promise<StorageOperationResult<AuditEntry[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const tenantAuditTrails = this.getTenantAuditTrails(tenant);
      const auditTrail = tenantAuditTrails.get(executionId) ?? [];
      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: auditTrail.map(e => ({ ...e })), // Return copies
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Performs batch operations efficiently in memory
   * @param operations - Array of operations to perform
   * @param tenantId - Optional tenant ID for multi-tenant isolation (defaults to 'single')
   */
  async batch(operations: BatchOperation[], tenantId?: string): Promise<StorageOperationResult<StorageOperationResult[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';

    try {
      const results: StorageOperationResult[] = [];

      for (const op of operations) {
        switch (op.operation) {
          case 'save':
            if (op.data) {
              results.push(await this.save(op.data as PersistentWorkflowExecution, tenant));
            }
            break;
          case 'update':
            if (op.data) {
              results.push(await this.update(op.executionId, op.data, tenant));
            }
            break;
          case 'delete':
            results.push(await this.delete(op.executionId, tenant));
            break;
        }
      }

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      return {
        success: true,
        data: results,
        metadata: {
          duration,
          provider: 'memory',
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
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Gets storage statistics for monitoring
   * @param tenantId - Optional tenant ID for tenant-specific stats
   */
  async getStats(tenantId?: string): Promise<StorageOperationResult<StorageStats>> {
    const startTime = Date.now();

    try {
      const now = Date.now();
      const uptime = now - this.stats.startTime;
      const avgLatency = this.stats.operations > 0 ? this.stats.totalLatency / this.stats.operations : 0;
      const operationsPerSecond = this.stats.operations > 0 ? (this.stats.operations / (uptime / 1000)) : 0;
      const errorRate = this.stats.operations > 0 ? (this.stats.errors / this.stats.operations) * 100 : 0;

      // Calculate storage size estimate (all tenants or specific tenant)
      let allExecutions: PersistentWorkflowExecution[] = [];
      if (tenantId) {
        const tenantExecutions = this.getTenantExecutions(tenantId);
        allExecutions = Array.from(tenantExecutions.values());
      } else {
        // Aggregate all tenants
        for (const tenantMap of this.executions.values()) {
          allExecutions.push(...Array.from(tenantMap.values()));
        }
      }
      const storageSize = JSON.stringify(allExecutions).length;

      const stats: StorageStats = {
        provider: 'memory',
        connected: this.initialized,
        totalExecutions: allExecutions.length,
        storageSize,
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
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Performs cleanup based on retention policy
   * @param tenantId - Optional tenant ID to cleanup specific tenant (if not provided, cleans all tenants)
   */
  async cleanup(tenantId?: string): Promise<StorageOperationResult<{ deletedCount: number }>> {
    const startTime = Date.now();

    try {
      let deletedCount = 0;
      const retention = this.config?.retention;

      if (retention) {
        const now = Date.now();
        const tenantsToClean = tenantId ? [tenantId] : Array.from(this.executions.keys());

        for (const tenant of tenantsToClean) {
          const tenantExecutions = this.getTenantExecutions(tenant);
          const executions = Array.from(tenantExecutions.entries());

          for (const [id, execution] of executions) {
            let shouldDelete = false;

            // Check age-based retention
            if (retention.maxAge) {
              const ageInDays = (now - execution.startedAt) / (1000 * 60 * 60 * 24);
              if (ageInDays > retention.maxAge) {
                shouldDelete = true;
              }
            }

            // Check count-based retention (delete oldest)
            if (retention.maxCount && tenantExecutions.size > retention.maxCount) {
              const sortedExecutions = executions.sort((a, b) => a[1].startedAt - b[1].startedAt);
              const excessCount = tenantExecutions.size - retention.maxCount;
              const isInExcess = sortedExecutions.slice(0, excessCount).some(([exId]) => exId === id);
              if (isInExcess) {
                shouldDelete = true;
              }
            }

            if (shouldDelete) {
              await this.delete(id, tenant);
              deletedCount++;
            }
          }
        }
      }

      const duration = Date.now() - startTime;
      this.recordOperation(duration);

      logger.info('Memory store cleanup completed', {
        deletedCount,
        tenantId: tenantId || 'all',
        tenantsCount: this.executions.size
      });

      return {
        success: true,
        data: { deletedCount },
        metadata: {
          duration,
          provider: 'memory'
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    }
  }

  /**
   * Closes the memory store (no-op for memory storage)
   */
  async close(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    this.initialized = false;

    // Calculate total executions across all tenants
    let totalExecutions = 0;
    for (const tenantMap of this.executions.values()) {
      totalExecutions += tenantMap.size;
    }

    logger.info('MemoryExecutionStore closed', {
      tenantsCount: this.executions.size,
      totalExecutions,
      totalOperations: this.stats.operations
    });

    return {
      success: true,
      metadata: {
        duration: Date.now() - startTime,
        provider: 'memory'
      }
    };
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

  async saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = 'single';

    try {
      const id = (workflow as unknown as { id?: string; workflowId?: string }).id
        || (workflow as unknown as { id?: string; workflowId?: string }).workflowId
        || workflow.name;

      const tenantWorkflows = this.getTenantWorkflows(tenant);
      tenantWorkflows.set(id, workflow);

      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    } catch (error) {
      return {
        success: false,
        error: String(error),
        metadata: { duration: Date.now() - startTime, provider: 'memory' }
      };
    }
  }

  /**
   * Gets a workflow by ID or name
   * Supports multiple lookup strategies for subworkflow compatibility:
   * 1. Direct key lookup (workflow id)
   * 2. Lookup by workflow name
   * 3. Lookup by internal workflow.id or workflow.workflowId field
   */
  async getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>> {
    const startTime = Date.now();
    const tenant = 'single';

    try {
      const tenantWorkflows = this.getTenantWorkflows(tenant);

      // Strategy 1: Direct key lookup
      let workflow = tenantWorkflows.get(workflowId);

      if (!workflow) {
        // Strategy 2: Lookup by workflow name (case-insensitive)
        const identifierLower = workflowId.toLowerCase();
        for (const [, wf] of tenantWorkflows) {
          if (wf.name === workflowId || wf.name?.toLowerCase() === identifierLower) {
            workflow = wf;
            break;
          }
        }
      }

      if (!workflow) {
        // Strategy 3: Lookup by internal id field
        for (const [, wf] of tenantWorkflows) {
          const wfAny = wf as unknown as { id?: string; workflowId?: string };
          if (wfAny.id === workflowId || wfAny.workflowId === workflowId) {
            workflow = wf;
            break;
          }
        }
      }

      return {
        success: true,
        data: workflow,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'memory'
        }
      };
    } catch (error) {
      return {
        success: false,
        error: String(error),
        metadata: { duration: Date.now() - startTime, provider: 'memory' }
      };
    }
  }
}

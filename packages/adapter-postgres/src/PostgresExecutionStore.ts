import type { Pool, QueryResult } from 'pg';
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
} from '@f8synapse/engine';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * PostgreSQL-backed Execution Store for @f8synapse/engine
 *
 * Implements the full IExecutionStore interface using the `pg` (node-postgres)
 * driver. All queries are parameterized ($1, $2, ...) — no SQL injection possible.
 *
 * The Pool is provided externally (consumer manages connection config and lifecycle).
 * tenantId is injected at construction time for strict tenant isolation.
 *
 * @example
 * ```typescript
 * import { Pool } from 'pg';
 * import { PostgresExecutionStore } from '@f8synapse/adapter-postgres';
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * const store = new PostgresExecutionStore('tenant-123', pool);
 * await store.initialize();
 * ```
 */
export class PostgresExecutionStore implements IExecutionStore {
  private readonly tenantId: string;
  private readonly pool: Pool;

  constructor(tenantId: string, pool: Pool) {
    this.tenantId = tenantId;
    this.pool = pool;
  }

  /**
   * Initializes the store by running schema DDL (idempotent CREATE TABLE IF NOT EXISTS).
   */
  async initialize(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      const schemaSql = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
      await this.pool.query(schemaSql);
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Saves a workflow execution. All values are parameterized.
   */
  async save(execution: PersistentWorkflowExecution): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      await this.pool.query(
        `INSERT INTO f8synapse_executions (id, tenant_id, workflow_id, status, state, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           state = EXCLUDED.state,
           updated_at = NOW()`,
        [execution.id, this.tenantId, execution.workflowId, execution.status, JSON.stringify(execution)],
      );
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Saves a workflow definition with upsert on (id, tenant_id).
   */
  async saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      const workflowAny = workflow as unknown as { id?: string; workflowId?: string };
      const id = workflowAny.id || workflowAny.workflowId || workflow.name;
      await this.pool.query(
        `INSERT INTO f8synapse_workflows (id, tenant_id, definition, created_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (id, tenant_id) DO UPDATE SET definition = EXCLUDED.definition`,
        [id, this.tenantId, JSON.stringify(workflow)],
      );
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Updates an existing workflow execution.
   */
  async update(executionId: UUID, updates: Partial<PersistentWorkflowExecution>): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      // Load existing to merge
      const existing = await this.load(executionId);
      if (!existing.success || !existing.data) {
        return {
          success: false,
          error: `Execution not found: ${executionId}`,
          metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
        };
      }
      const merged: PersistentWorkflowExecution = { ...existing.data, ...updates };
      await this.pool.query(
        `UPDATE f8synapse_executions
         SET status = $1, state = $2, updated_at = NOW()
         WHERE id = $3 AND tenant_id = $4`,
        [merged.status, JSON.stringify(merged), executionId, this.tenantId],
      );
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Loads a workflow execution by ID, scoped to this tenant.
   */
  async load(executionId: UUID): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>> {
    const startTime = Date.now();
    try {
      const result: QueryResult = await this.pool.query(
        `SELECT state FROM f8synapse_executions WHERE id = $1 AND tenant_id = $2`,
        [executionId, this.tenantId],
      );
      const execution = result.rows.length > 0
        ? (result.rows[0].state as PersistentWorkflowExecution)
        : undefined;
      return {
        success: true,
        data: execution,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Loads a workflow definition by ID, scoped to this tenant.
   */
  async getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>> {
    const startTime = Date.now();
    try {
      const result: QueryResult = await this.pool.query(
        `SELECT definition FROM f8synapse_workflows WHERE id = $1 AND tenant_id = $2`,
        [workflowId, this.tenantId],
      );
      const workflow = result.rows.length > 0
        ? (result.rows[0].definition as WorkflowDefinition)
        : undefined;
      return {
        success: true,
        data: workflow,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Lists executions for this tenant with optional filters.
   * All filter values are parameterized.
   */
  async list(filters?: ExecutionFilters): Promise<StorageOperationResult<PersistentWorkflowExecution[]>> {
    const startTime = Date.now();
    try {
      const params: unknown[] = [this.tenantId];
      let whereClause = 'WHERE tenant_id = $1';

      if (filters?.status) {
        const statuses = Array.isArray(filters.status) ? filters.status : [filters.status];
        params.push(statuses);
        whereClause += ` AND status = ANY($${params.length})`;
      }

      if (filters?.workflowId) {
        params.push(filters.workflowId);
        whereClause += ` AND workflow_id = $${params.length}`;
      }

      let query = `SELECT state FROM f8synapse_executions ${whereClause} ORDER BY created_at DESC`;

      const pagination = filters?.pagination;
      if (pagination) {
        params.push(pagination.limit);
        query += ` LIMIT $${params.length}`;
        params.push(pagination.offset);
        query += ` OFFSET $${params.length}`;
      }

      const result: QueryResult = await this.pool.query(query, params);
      const executions = result.rows.map((row) => row.state as PersistentWorkflowExecution);
      return {
        success: true,
        data: executions,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Deletes a workflow execution by ID, scoped to this tenant.
   */
  async delete(executionId: UUID): Promise<StorageOperationResult<boolean>> {
    const startTime = Date.now();
    try {
      const result: QueryResult = await this.pool.query(
        `DELETE FROM f8synapse_executions WHERE id = $1 AND tenant_id = $2`,
        [executionId, this.tenantId],
      );
      return {
        success: true,
        data: (result.rowCount ?? 0) > 0,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Saves a checkpoint for an execution.
   */
  async saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      await this.pool.query(
        `INSERT INTO f8synapse_checkpoints (id, execution_id, tenant_id, node_id, state, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state`,
        [
          checkpoint.id,
          checkpoint.executionId,
          this.tenantId,
          checkpoint.nodeId,
          JSON.stringify(checkpoint),
        ],
      );
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Retrieves checkpoints by execution ID and/or specific checkpoint ID.
   */
  async getCheckpoints(executionId?: UUID, checkpointId?: UUID): Promise<StorageOperationResult<ExecutionCheckpoint[]>> {
    const startTime = Date.now();
    try {
      let query: string;
      let params: unknown[];

      if (checkpointId) {
        query = `SELECT state FROM f8synapse_checkpoints WHERE id = $1 AND tenant_id = $2`;
        params = [checkpointId, this.tenantId];
      } else if (executionId) {
        query = `SELECT state FROM f8synapse_checkpoints WHERE execution_id = $1 AND tenant_id = $2 ORDER BY created_at`;
        params = [executionId, this.tenantId];
      } else {
        return {
          success: true,
          data: [],
          metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
        };
      }

      const result: QueryResult = await this.pool.query(query, params);
      const checkpoints = result.rows.map((row) => row.state as ExecutionCheckpoint);
      return {
        success: true,
        data: checkpoints,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Adds an audit entry for an execution.
   */
  async addAuditEntry(entry: AuditEntry): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      await this.pool.query(
        `INSERT INTO f8synapse_audit (id, execution_id, tenant_id, event_type, node_id, details, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          entry.id,
          entry.executionId,
          this.tenantId,
          entry.eventType,
          entry.nodeId ?? null,
          JSON.stringify(entry.details),
        ],
      );
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Retrieves the audit trail for an execution in chronological order.
   */
  async getAuditTrail(executionId: UUID): Promise<StorageOperationResult<AuditEntry[]>> {
    const startTime = Date.now();
    try {
      const result: QueryResult = await this.pool.query(
        `SELECT id, execution_id, event_type, node_id, details, created_at
         FROM f8synapse_audit
         WHERE execution_id = $1 AND tenant_id = $2
         ORDER BY created_at`,
        [executionId, this.tenantId],
      );
      const entries: AuditEntry[] = result.rows.map((row) => ({
        id: row.id as UUID,
        executionId: row.execution_id as UUID,
        timestamp: new Date(row.created_at as string).getTime(),
        eventType: row.event_type as AuditEntry['eventType'],
        nodeId: row.node_id as string | undefined,
        details: row.details as AuditEntry['details'],
      }));
      return {
        success: true,
        data: entries,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Performs batch operations sequentially within the same pool.
   * Note: No explicit transaction in 0.1.0 — future enhancement.
   */
  async batch(operations: BatchOperation[]): Promise<StorageOperationResult<StorageOperationResult[]>> {
    const startTime = Date.now();
    try {
      const results: StorageOperationResult[] = [];
      for (const op of operations) {
        switch (op.operation) {
          case 'save':
            if (op.data) {
              results.push(await this.save(op.data as PersistentWorkflowExecution));
            }
            break;
          case 'update':
            if (op.data) {
              results.push(await this.update(op.executionId, op.data));
            }
            break;
          case 'delete':
            results.push(await this.delete(op.executionId));
            break;
        }
      }
      return {
        success: true,
        data: results,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Returns storage statistics: total executions by status for this tenant.
   */
  async getStats(): Promise<StorageOperationResult<StorageStats>> {
    const startTime = Date.now();
    try {
      const result: QueryResult = await this.pool.query(
        `SELECT COUNT(*) AS total FROM f8synapse_executions WHERE tenant_id = $1`,
        [this.tenantId],
      );
      const total = parseInt(String(result.rows[0]?.total ?? '0'), 10);
      const stats: StorageStats = {
        provider: 'postgresql',
        connected: true,
        totalExecutions: total,
        performance: {
          avgLatency: 0,
          operationsPerSecond: 0,
          errorRate: 0,
        },
      };
      return {
        success: true,
        data: stats,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Deletes old executions (older than 30 days) for this tenant.
   */
  async cleanup(): Promise<StorageOperationResult<{ deletedCount: number }>> {
    const startTime = Date.now();
    try {
      const result: QueryResult = await this.pool.query(
        `DELETE FROM f8synapse_executions
         WHERE tenant_id = $1 AND created_at < NOW() - INTERVAL '30 days'`,
        [this.tenantId],
      );
      return {
        success: true,
        data: { deletedCount: result.rowCount ?? 0 },
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }

  /**
   * Closes the pg Pool connection.
   */
  async close(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      await this.pool.end();
      return {
        success: true,
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: { duration: Date.now() - startTime, provider: 'postgresql' },
      };
    }
  }
}

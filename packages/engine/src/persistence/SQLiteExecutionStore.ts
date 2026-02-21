import {
  IExecutionStore,
  StorageConfig,
  StorageOperationResult,
  PersistentWorkflowExecution,
  ExecutionFilters,
  ExecutionCheckpoint,
  AuditEntry,
  BatchOperation,
  StorageStats
} from '../types/persistence';
import { UUID } from '../types/common';
import { WorkflowDefinition } from '../types/node';
import { logger } from '../utils/logger';

/**
 * SQLite-based execution store for local persistent storage
 * 
 * Features:
 * - Local file-based storage
 * - SQL querying capabilities
 * - ACID transactions
 * - Suitable for single-instance deployments
 * 
 * Note: Requires 'sqlite3' package to be installed: npm install sqlite3
 */
export class SQLiteExecutionStore implements IExecutionStore {
  private db: any; // SQLite database connection
  private dbPath: string;

  constructor(
    private tenantId: string,
    private config: StorageConfig
  ) {
    this.dbPath = this.config.connection?.database || `./data/${tenantId}/workflow.db`;
  }

  async initialize(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      // Dynamic import of SQLite to avoid dependency issues
      let sqlite3;
      try {
        sqlite3 = await import('sqlite3');
      } catch {
        return {
          success: false,
          error: 'SQLite client not available. Install sqlite3: npm install sqlite3',
          metadata: {
            duration: Date.now() - startTime,
            provider: 'sqlite'
          }
        };
      }

      // Create directory if it doesn't exist
      const path = await import('path');
      const fs = await import('fs/promises');
      const dir = path.dirname(this.dbPath);
      await fs.mkdir(dir, { recursive: true });

      // Initialize database
      this.db = new sqlite3.Database(this.dbPath);

      // Create tables
      await this.createTables();

      logger.info('SQLiteExecutionStore initialized', {
        tenantId: this.tenantId,
        dbPath: this.dbPath
      });

      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'sqlite'
        }
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'sqlite'
        }
      };
    }
  }

  private async createTables(): Promise<void> {
    return new Promise((resolve, reject) => {
      const sql = `
        CREATE TABLE IF NOT EXISTS executions (
          id TEXT PRIMARY KEY,
          workflow_id TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at INTEGER NOT NULL,
          completed_at INTEGER,
          current_node TEXT,
          variables TEXT NOT NULL,
          results TEXT NOT NULL,
          error TEXT,
          persistence TEXT,
          created_at INTEGER DEFAULT (strftime('%s', 'now'))
        );
        
        CREATE TABLE IF NOT EXISTS checkpoints (
          id TEXT PRIMARY KEY,
          execution_id TEXT NOT NULL,
          node_id TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          state TEXT NOT NULL,
          metadata TEXT,
          FOREIGN KEY (execution_id) REFERENCES executions (id)
        );
        
        CREATE TABLE IF NOT EXISTS audit_entries (
          id TEXT PRIMARY KEY,
          execution_id TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          event_type TEXT NOT NULL,
          node_id TEXT,
          details TEXT NOT NULL,
          FOREIGN KEY (execution_id) REFERENCES executions (id)
        );
        
        CREATE INDEX IF NOT EXISTS idx_executions_workflow_id ON executions(workflow_id);
        CREATE INDEX IF NOT EXISTS idx_executions_status ON executions(status);
        CREATE INDEX IF NOT EXISTS idx_checkpoints_execution_id ON checkpoints(execution_id);
        CREATE INDEX IF NOT EXISTS idx_audit_execution_id ON audit_entries(execution_id);

        CREATE TABLE IF NOT EXISTS workflows (
          id TEXT PRIMARY KEY,
          definition TEXT NOT NULL,
          created_at INTEGER DEFAULT (strftime('%s', 'now')),
          updated_at INTEGER DEFAULT (strftime('%s', 'now'))
        );
      `;

      this.db.exec(sql, (error: any) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  async save(execution: PersistentWorkflowExecution): Promise<StorageOperationResult<void>> {
    try {
      const sql = `
        INSERT OR REPLACE INTO executions 
        (id, workflow_id, status, started_at, completed_at, current_node, variables, results, error, persistence)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const params = [
        execution.id,
        execution.workflowId,
        execution.status,
        execution.startedAt,
        execution.completedAt || null,
        execution.currentNode || null,
        JSON.stringify(execution.variables),
        JSON.stringify(execution.results),
        execution.error || null,
        JSON.stringify(execution.persistence || {})
      ];

      await this.runQuery(sql, params);
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async load(executionId: UUID): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>> {
    try {
      const sql = `SELECT * FROM executions WHERE id = ?`;
      const row = await this.getQuery(sql, [executionId]);

      if (!row) {
        return { success: true, data: undefined };
      }

      const execution: PersistentWorkflowExecution = {
        id: row.id,
        workflowId: row.workflow_id,
        status: row.status,
        startedAt: row.started_at,
        completedAt: row.completed_at || undefined,
        currentNode: row.current_node || undefined,
        variables: JSON.parse(row.variables),
        results: JSON.parse(row.results),
        error: row.error || undefined,
        persistence: JSON.parse(row.persistence || '{}')
      };

      return { success: true, data: execution };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async update(executionId: UUID, execution: Partial<PersistentWorkflowExecution>): Promise<StorageOperationResult<void>> {
    try {
      const loadResult = await this.load(executionId);
      if (!loadResult.success || !loadResult.data) {
        return { success: false, error: 'Execution not found for update' };
      }

      const updated = { ...loadResult.data, ...execution, id: executionId };
      return await this.save(updated);
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>> {
    try {
      const id = (workflow as any).id || (workflow as any).workflowId || workflow.name;
      const sql = `
        INSERT OR REPLACE INTO workflows (id, definition, updated_at)
        VALUES (?, ?, strftime('%s', 'now'))
      `;
      await this.runQuery(sql, [id, JSON.stringify(workflow)]);
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>> {
    try {
      const sql = `SELECT definition FROM workflows WHERE id = ?`;
      const row = await this.getQuery(sql, [workflowId]);

      if (!row) {
        return { success: true, data: undefined };
      }

      const workflow = JSON.parse(row.definition) as WorkflowDefinition;
      return { success: true, data: workflow };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async delete(executionId: UUID): Promise<StorageOperationResult<boolean>> {
    try {
      const sql = `DELETE FROM executions WHERE id = ?`;
      await this.runQuery(sql, [executionId]);
      return { success: true, data: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        data: false
      };
    }
  }

  async list(filters?: ExecutionFilters): Promise<StorageOperationResult<PersistentWorkflowExecution[]>> {
    try {
      let sql = `SELECT * FROM executions WHERE 1=1`;
      const params: any[] = [];

      if (filters?.workflowId) {
        sql += ` AND workflow_id = ?`;
        params.push(filters.workflowId);
      }

      if (filters?.status) {
        if (Array.isArray(filters.status)) {
          sql += ` AND status IN (${filters.status.map(() => '?').join(',')})`;
          params.push(...filters.status);
        } else {
          sql += ` AND status = ?`;
          params.push(filters.status);
        }
      }

      if (filters?.sort) {
        const sortField = filters.sort.field === 'startedAt' ? 'started_at' :
          filters.sort.field === 'completedAt' ? 'completed_at' :
            filters.sort.field;
        sql += ` ORDER BY ${sortField} ${filters.sort.direction}`;
      }

      if (filters?.pagination) {
        sql += ` LIMIT ? OFFSET ?`;
        params.push(filters.pagination.limit, filters.pagination.offset);
      }

      const rows = await this.allQuery(sql, params);
      const executions: PersistentWorkflowExecution[] = rows.map((row: any) => ({
        id: row.id,
        workflowId: row.workflow_id,
        status: row.status,
        startedAt: row.started_at,
        completedAt: row.completed_at || undefined,
        currentNode: row.current_node || undefined,
        variables: JSON.parse(row.variables),
        results: JSON.parse(row.results),
        error: row.error || undefined,
        persistence: JSON.parse(row.persistence || '{}')
      }));

      return { success: true, data: executions };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  // Simplified implementations for other required methods
  async saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<StorageOperationResult<void>> {
    try {
      const sql = `INSERT OR REPLACE INTO checkpoints (id, execution_id, node_id, timestamp, state, metadata) VALUES (?, ?, ?, ?, ?, ?)`;
      await this.runQuery(sql, [
        checkpoint.id,
        checkpoint.executionId,
        checkpoint.nodeId,
        checkpoint.timestamp,
        JSON.stringify(checkpoint.state),
        JSON.stringify(checkpoint.metadata || {})
      ]);
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async getCheckpoints(_executionId?: UUID, _checkpointId?: UUID): Promise<StorageOperationResult<ExecutionCheckpoint[]>> {
    return { success: true, data: [] }; // Simplified
  }

  async addAuditEntry(entry: AuditEntry): Promise<StorageOperationResult<void>> {
    try {
      const sql = `INSERT INTO audit_entries (id, execution_id, timestamp, event_type, node_id, details) VALUES (?, ?, ?, ?, ?, ?)`;
      await this.runQuery(sql, [
        entry.id,
        entry.executionId,
        entry.timestamp,
        entry.eventType,
        entry.nodeId || null,
        JSON.stringify(entry.details)
      ]);
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async getAuditTrail(_executionId: UUID): Promise<StorageOperationResult<AuditEntry[]>> {
    return { success: true, data: [] }; // Simplified
  }

  async batch(operations: BatchOperation[]): Promise<StorageOperationResult<StorageOperationResult[]>> {
    const results: StorageOperationResult[] = [];
    for (const op of operations) {
      switch (op.operation) {
        case 'save':
          if (op.data) results.push(await this.save(op.data as PersistentWorkflowExecution));
          break;
        case 'update':
          if (op.data) results.push(await this.update(op.executionId, op.data));
          break;
        case 'delete':
          results.push(await this.delete(op.executionId));
          break;
      }
    }
    return { success: true, data: results };
  }

  async getStats(): Promise<StorageOperationResult<StorageStats>> {
    try {
      const countResult = await this.getQuery(`SELECT COUNT(*) as count FROM executions`, []);
      const stats: StorageStats = {
        provider: 'sqlite',
        connected: true,
        totalExecutions: countResult.count,
        performance: { avgLatency: 0, operationsPerSecond: 0, errorRate: 0 }
      };
      return { success: true, data: stats };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        data: {
          provider: 'sqlite',
          connected: false,
          totalExecutions: 0,
          performance: { avgLatency: 0, operationsPerSecond: 0, errorRate: 100 }
        }
      };
    }
  }

  async cleanup(): Promise<StorageOperationResult<{ deletedCount: number }>> {
    return { success: true, data: { deletedCount: 0 } };
  }

  async close(): Promise<StorageOperationResult<void>> {
    try {
      if (this.db) {
        this.db.close();
        this.db = null;
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  // Helper methods for SQLite operations
  private runQuery(sql: string, params: any[]): Promise<any> {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function (this: any, error: any) {
        if (error) reject(error);
        else resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  }

  private getQuery(sql: string, params: any[]): Promise<any> {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (error: any, row: any) => {
        if (error) reject(error);
        else resolve(row);
      });
    });
  }

  private allQuery(sql: string, params: any[]): Promise<any[]> {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (error: any, rows: any[]) => {
        if (error) reject(error);
        else resolve(rows);
      });
    });
  }
}

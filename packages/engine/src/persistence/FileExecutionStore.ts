import { UUID } from '../types/common';
import { WorkflowDefinition } from '../types/node';
import {
  IExecutionStore,
  PersistentWorkflowExecution,
  ExecutionCheckpoint,
  AuditEntry,
  ExecutionFilters,
  StorageOperationResult,
  BatchOperation,
  StorageStats,
  StorageConfig
} from '../types/persistence';
import { logger } from '../utils/logger';
import { promises as fs } from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';

export class FileExecutionStore implements IExecutionStore {
  private basePath: string;
  private initialized = false;
  private stats = {
    operations: 0,
    totalLatency: 0,
    errors: 0,
    startTime: Date.now()
  };

  constructor(private config: Partial<StorageConfig> = {}) {
    this.basePath = config.connection?.database || './workflow_data';
  }

  private getTenantBasePath(tenantId: string = 'single'): string {
    return path.join(this.basePath, tenantId);
  }

  async initialize(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    try {
      await this.ensureDirectories();
      await this.ensureMetadata();
      this.initialized = true;
      logger.info('FileExecutionStore initialized', {
        provider: 'file',
        basePath: this.basePath,
      });
      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'file',
          details: { basePath: this.basePath }
        }
      };
    } catch (error) {
      this.recordError();
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'file'
        }
      };
    }
  }

  async save(execution: PersistentWorkflowExecution, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      await this.ensureDirectories(tenant);
      const filePath = this.getExecutionPath(execution.id, tenant);
      await this.writeJsonFile(filePath, execution);
      this.recordOperation(Date.now() - startTime);
      return { success: true, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async update(executionId: UUID, updates: Partial<PersistentWorkflowExecution>, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const loadResult = await this.load(executionId, tenant);
      if (!loadResult.success || !loadResult.data) {
        return { success: false, error: `Execution not found: ${executionId}`, metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      const updated = { ...loadResult.data, ...updates };
      const filePath = this.getExecutionPath(executionId, tenant);
      await this.writeJsonFile(filePath, updated);
      this.recordOperation(Date.now() - startTime);
      return { success: true, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async load(executionId: UUID, tenantId?: string): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const filePath = this.getExecutionPath(executionId, tenant);
      if (!(await this.fileExists(filePath))) {
        return { success: true, data: undefined, metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      const data = await this.readJsonFile(filePath);
      this.recordOperation(Date.now() - startTime);
      return { success: true, data, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async list(filters?: ExecutionFilters, tenantId?: string): Promise<StorageOperationResult<PersistentWorkflowExecution[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const executionsDir = path.join(this.getTenantBasePath(tenant), 'executions');
      if (!(await this.directoryExists(executionsDir))) {
        return { success: true, data: [], metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      const files = await fs.readdir(executionsDir);
      const executions: PersistentWorkflowExecution[] = [];
      for (const file of files) {
        if (file.endsWith('.json')) {
          const data = await this.readJsonFile(path.join(executionsDir, file));
          executions.push(data);
        }
      }
      // Basic filtering for demonstration. A real implementation would be more robust.
      const filtered = executions.filter(ex => {
        if (filters?.status && ex.status !== filters.status) return false;
        if (filters?.workflowId && ex.workflowId !== filters.workflowId) return false;
        return true;
      });
      this.recordOperation(Date.now() - startTime);
      return { success: true, data: filtered, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async delete(executionId: UUID, tenantId?: string): Promise<StorageOperationResult<boolean>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const filePath = this.getExecutionPath(executionId, tenant);
      if (await this.fileExists(filePath)) {
        await fs.unlink(filePath);
        this.recordOperation(Date.now() - startTime);
        return { success: true, data: true, metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      return { success: true, data: false, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async saveCheckpoint(checkpoint: ExecutionCheckpoint, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      await this.ensureDirectories(tenant);
      const filePath = this.getCheckpointPath(checkpoint.executionId, checkpoint.id, tenant);
      await this.writeJsonFile(filePath, checkpoint);
      this.recordOperation(Date.now() - startTime);
      return { success: true, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async getCheckpoints(executionId?: UUID, checkpointId?: UUID, tenantId?: string): Promise<StorageOperationResult<ExecutionCheckpoint[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const checkpointsDir = path.join(this.getTenantBasePath(tenant), 'checkpoints');
      if (!(await this.directoryExists(checkpointsDir))) {
        return { success: true, data: [], metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      const files = await fs.readdir(checkpointsDir);
      const checkpoints: ExecutionCheckpoint[] = [];
      for (const file of files) {
        if (file.endsWith('.json')) {
          if (executionId && !file.startsWith(`${executionId}_`)) continue;
          if (checkpointId && !file.includes(`_${checkpointId}.json`)) continue;
          const data = await this.readJsonFile(path.join(checkpointsDir, file));
          checkpoints.push(data);
        }
      }
      this.recordOperation(Date.now() - startTime);
      return { success: true, data: checkpoints, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async addAuditEntry(entry: AuditEntry, tenantId?: string): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      await this.ensureDirectories(tenant);
      const auditFilePath = this.getAuditPath(entry.executionId, tenant);
      let auditTrail: AuditEntry[] = [];
      if (await this.fileExists(auditFilePath)) {
        auditTrail = await this.readJsonFile(auditFilePath);
      }
      auditTrail.push(entry);
      await this.writeJsonFile(auditFilePath, auditTrail);
      this.recordOperation(Date.now() - startTime);
      return { success: true, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async getAuditTrail(executionId: UUID, tenantId?: string): Promise<StorageOperationResult<AuditEntry[]>> {
    const startTime = Date.now();
    const tenant = tenantId || 'single';
    try {
      const auditFilePath = this.getAuditPath(executionId, tenant);
      if (!(await this.fileExists(auditFilePath))) {
        return { success: true, data: [], metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      const auditTrail = await this.readJsonFile(auditFilePath);
      this.recordOperation(Date.now() - startTime);
      return { success: true, data: auditTrail, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async batch(operations: BatchOperation[], tenantId?: string): Promise<StorageOperationResult<StorageOperationResult[]>> {
    const startTime = Date.now();
    const results: StorageOperationResult[] = [];
    for (const op of operations) {
      switch (op.operation) {
        case 'save':
          results.push(await this.save(op.data as PersistentWorkflowExecution, tenantId));
          break;
        case 'update':
          results.push(await this.update(op.executionId, op.data!, tenantId));
          break;
        case 'delete':
          results.push(await this.delete(op.executionId, tenantId));
          break;
      }
    }
    this.recordOperation(Date.now() - startTime);
    return { success: true, data: results, metadata: { duration: Date.now() - startTime, provider: 'file' } };
  }

  async getStats(): Promise<StorageOperationResult<StorageStats>> {
    const uptime = Date.now() - this.stats.startTime;
    const stats: StorageStats = {
      provider: 'file',
      connected: this.initialized,
      totalExecutions: 0, // Simplified for this example
      performance: {
        avgLatency: this.stats.operations > 0 ? this.stats.totalLatency / this.stats.operations : 0,
        operationsPerSecond: uptime > 0 ? this.stats.operations / (uptime / 1000) : 0,
        errorRate: this.stats.operations > 0 ? this.stats.errors / this.stats.operations : 0,
      },
    };
    return { success: true, data: stats, metadata: { duration: 0, provider: 'file' } };
  }

  async cleanup(): Promise<StorageOperationResult<{ deletedCount: number }>> {
    // Placeholder for retention policy implementation
    return { success: true, data: { deletedCount: 0 }, metadata: { duration: 0, provider: 'file' } };
  }

  async close(): Promise<StorageOperationResult<void>> {
    this.initialized = false;
    return { success: true, metadata: { duration: 0, provider: 'file' } };
  }

  async saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();
    const tenant = 'single';
    try {
      await this.ensureDirectories(tenant);
      const id = (workflow as any).id || (workflow as any).workflowId || workflow.name;
      const filePath = this.getWorkflowPath(id, tenant);
      await this.writeJsonFile(filePath, workflow);
      this.recordOperation(Date.now() - startTime);
      return { success: true, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  async getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>> {
    const startTime = Date.now();
    const tenant = 'single';
    try {
      const filePath = this.getWorkflowPath(workflowId, tenant);
      if (!(await this.fileExists(filePath))) {
        return { success: true, data: undefined, metadata: { duration: Date.now() - startTime, provider: 'file' } };
      }
      const data = await this.readJsonFile(filePath);
      this.recordOperation(Date.now() - startTime);
      return { success: true, data, metadata: { duration: Date.now() - startTime, provider: 'file' } };
    } catch (error) {
      this.recordError();
      return { success: false, error: String(error), metadata: { duration: Date.now() - startTime, provider: 'file' } };
    }
  }

  private async ensureDirectories(tenantId: string = 'single'): Promise<void> {
    const tenantBase = this.getTenantBasePath(tenantId);
    const dirs = [
      tenantBase,
      path.join(tenantBase, 'executions'),
      path.join(tenantBase, 'checkpoints'),
      path.join(tenantBase, 'audit'),
      path.join(tenantBase, 'workflows')
    ];
    for (const dir of dirs) {
      await fs.mkdir(dir, { recursive: true });
    }
  }

  private async ensureMetadata(tenantId: string = 'single'): Promise<void> {
    const metadataPath = path.join(this.getTenantBasePath(tenantId), 'metadata.json');
    if (!(await this.fileExists(metadataPath))) {
      await this.writeJsonFile(metadataPath, { createdAt: new Date().toISOString() });
    }
  }

  private getExecutionPath(executionId: UUID, tenantId: string): string {
    return path.join(this.getTenantBasePath(tenantId), 'executions', `${executionId}.json`);
  }

  private getCheckpointPath(executionId: UUID, checkpointId: UUID, tenantId: string): string {
    return path.join(this.getTenantBasePath(tenantId), 'checkpoints', `${executionId}_${checkpointId}.json`);
  }

  private getAuditPath(executionId: UUID, tenantId: string): string {
    return path.join(this.getTenantBasePath(tenantId), 'audit', `${executionId}_audit.json`);
  }

  private getWorkflowPath(workflowId: string, tenantId: string): string {
    return path.join(this.getTenantBasePath(tenantId), 'workflows', `${workflowId}.json`);
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  private async directoryExists(dirPath: string): Promise<boolean> {
    try {
      const stats = await fs.stat(dirPath);
      return stats.isDirectory();
    } catch {
      return false;
    }
  }

  private async readJsonFile(filePath: string): Promise<any> {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content);
  }

  private async writeJsonFile(filePath: string, data: any): Promise<void> {
    await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  private recordOperation(duration: number): void {
    this.stats.operations++;
    this.stats.totalLatency += duration;
  }

  private recordError(): void {
    this.stats.errors++;
  }
}

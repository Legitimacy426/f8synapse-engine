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
 * Redis-based execution store for high-performance caching and persistence
 * 
 * Features:
 * - TTL-based automatic cleanup
 * - High-performance read/write operations
 * - Optional persistence to disk
 * - Suitable for distributed deployments
 * 
 * Note: Requires 'ioredis' package to be installed: npm install ioredis
 */
export class RedisExecutionStore implements IExecutionStore {
  private redis: any; // Redis client type
  private keyPrefix: string;
  private defaultTTL: number;

  constructor(
    private tenantId: string,
    private config: StorageConfig
  ) {
    this.keyPrefix = `workflow:${tenantId}`;
    this.defaultTTL = (this.config.connection?.options as any)?.ttl || 86400; // 24 hours default
  }

  async initialize(): Promise<StorageOperationResult<void>> {
    const startTime = Date.now();

    try {
      // Dynamic import of Redis client to avoid dependency issues
      let Redis;
      try {
        Redis = await import('ioredis').then(m => m.default);
      } catch {
        return {
          success: false,
          error: 'Redis client not available. Install ioredis: npm install ioredis',
          metadata: {
            duration: Date.now() - startTime,
            provider: 'redis'
          }
        };
      }

      const redisConfig = {
        host: this.config.connection?.host || 'localhost',
        port: this.config.connection?.port || 6379,
        password: this.config.connection?.credentials?.password,
        db: this.config.connection?.database ? parseInt(this.config.connection.database) : 0,
        retryDelayOnFailover: 100,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 3,
        lazyConnect: true
      };

      this.redis = new Redis(redisConfig);
      await this.redis.ping();

      logger.info('RedisExecutionStore initialized', {
        tenantId: this.tenantId,
        host: redisConfig.host,
        port: redisConfig.port
      });

      return {
        success: true,
        metadata: {
          duration: Date.now() - startTime,
          provider: 'redis'
        }
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          duration: Date.now() - startTime,
          provider: 'redis'
        }
      };
    }
  }

  async save(execution: PersistentWorkflowExecution): Promise<StorageOperationResult<void>> {
    const _startTime = Date.now();

    try {
      const key = this.getExecutionKey(execution.id);
      const serialized = JSON.stringify(execution);

      await this.redis.setex(key, this.defaultTTL, serialized);

      const listKey = this.getExecutionListKey();
      await this.redis.sadd(listKey, execution.id);
      await this.redis.expire(listKey, this.defaultTTL);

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
      const key = this.getExecutionKey(executionId);
      const data = await this.redis.get(key);

      if (!data) {
        return { success: true, data: undefined };
      }

      const execution = JSON.parse(data) as PersistentWorkflowExecution;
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
      const key = `${this.keyPrefix}:workflow:${id}`;
      const serialized = JSON.stringify(workflow);

      await this.redis.setex(key, this.defaultTTL, serialized);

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
      const key = `${this.keyPrefix}:workflow:${workflowId}`;
      const data = await this.redis.get(key);

      if (!data) {
        return { success: true, data: undefined };
      }

      const workflow = JSON.parse(data) as WorkflowDefinition;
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
      const key = this.getExecutionKey(executionId);
      const listKey = this.getExecutionListKey();

      const pipeline = this.redis.pipeline();
      pipeline.del(key);
      pipeline.srem(listKey, executionId);
      await pipeline.exec();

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
      const listKey = this.getExecutionListKey();
      const executionIds = await this.redis.smembers(listKey);

      const limit = filters?.pagination?.limit || 100;
      const offset = filters?.pagination?.offset || 0;
      const paginatedIds = executionIds.slice(offset, offset + limit);

      const loadPromises = paginatedIds.map((id: string) => this.load(id));
      const loadResults = await Promise.all(loadPromises);

      const executions: PersistentWorkflowExecution[] = [];
      for (const result of loadResults) {
        if (result.success && result.data) {
          executions.push(result.data);
        }
      }

      return { success: true, data: executions };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<StorageOperationResult<void>> {
    try {
      const key = `${this.keyPrefix}:checkpoint:${checkpoint.id}`;
      await this.redis.setex(key, this.defaultTTL, JSON.stringify(checkpoint));
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async getCheckpoints(_executionId?: UUID, _checkpointId?: UUID): Promise<StorageOperationResult<ExecutionCheckpoint[]>> {
    // Simplified implementation - would need proper indexing in production
    return { success: true, data: [] };
  }

  async addAuditEntry(entry: AuditEntry): Promise<StorageOperationResult<void>> {
    try {
      const key = `${this.keyPrefix}:audit:${entry.id}`;
      await this.redis.setex(key, this.defaultTTL, JSON.stringify(entry));
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  async getAuditTrail(_executionId: UUID): Promise<StorageOperationResult<AuditEntry[]>> {
    // Simplified implementation - would need proper indexing in production
    return { success: true, data: [] };
  }

  async batch(operations: BatchOperation[]): Promise<StorageOperationResult<StorageOperationResult[]>> {
    const results: StorageOperationResult[] = [];

    for (const op of operations) {
      try {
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
      } catch (error) {
        results.push({
          success: false,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    return { success: true, data: results };
  }

  async getStats(): Promise<StorageOperationResult<StorageStats>> {
    try {
      const listKey = this.getExecutionListKey();
      const executionCount = await this.redis.scard(listKey);

      const stats: StorageStats = {
        provider: 'redis',
        connected: true,
        totalExecutions: executionCount,
        performance: {
          avgLatency: 0,
          operationsPerSecond: 0,
          errorRate: 0
        }
      };

      return { success: true, data: stats };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        data: {
          provider: 'redis',
          connected: false,
          totalExecutions: 0,
          performance: {
            avgLatency: 0,
            operationsPerSecond: 0,
            errorRate: 100
          }
        }
      };
    }
  }

  async cleanup(): Promise<StorageOperationResult<{ deletedCount: number }>> {
    // Basic cleanup implementation
    return { success: true, data: { deletedCount: 0 } };
  }

  async close(): Promise<StorageOperationResult<void>> {
    try {
      if (this.redis) {
        await this.redis.quit();
        this.redis = null;
      }

      logger.info('RedisExecutionStore closed', { tenantId: this.tenantId });
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private getExecutionKey(executionId: UUID): string {
    return `${this.keyPrefix}:execution:${executionId}`;
  }

  private getExecutionListKey(): string {
    return `${this.keyPrefix}:executions`;
  }
}

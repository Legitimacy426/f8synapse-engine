import {
  IExecutionStore,
  StorageConfig,
  StorageOperationResult,
  PersistentWorkflowExecution
} from '../types/persistence';
import { WorkflowDefinition } from '../types/node';
import { MemoryExecutionStore } from './MemoryExecutionStore';
import { FileExecutionStore } from './FileExecutionStore';
import { ConvexExecutionStore } from './ConvexExecutionStore';
import { RedisExecutionStore } from './RedisExecutionStore';
import { SQLiteExecutionStore } from './SQLiteExecutionStore';
import { logger } from '../utils/logger';

export class StorageManager {
  private store: IExecutionStore | null = null;
  private config: StorageConfig;
  private tenantId: string;
  private convexClient?: any; // Injected ConvexHttpClient for Convex provider
  private convexApi?: any;    // Injected generated API reference for Convex provider
  /** Tracks whether the store has been initialized (relevant for injected stores) */
  private initialized = false;
  /** Pre-constructed store provided via fromStore() — bypasses createStore() */
  private injectedStore: IExecutionStore | null = null;

  constructor(
    tenantId: string,
    config: Partial<StorageConfig> = {},
    convexDeps?: { client: any; api: any }
  ) {
    if (!tenantId) {
      throw new Error('StorageManager requires a valid tenantId.');
    }
    this.tenantId = tenantId;
    this.config = {
      provider: 'memory',
      ...config,
    };
    this.convexClient = convexDeps?.client;
    this.convexApi = convexDeps?.api;
  }

  /**
   * Creates a StorageManager that wraps an already-constructed IExecutionStore.
   * Use this when injecting a pre-built store via EngineFactoryConfig.store,
   * bypassing StorageManager's internal factory and Convex dependency requirements.
   *
   * @param store - Pre-constructed execution store instance
   * @returns A StorageManager wrapping the provided store
   */
  static fromStore(store: IExecutionStore): StorageManager {
    const manager = new StorageManager('injected', { provider: 'memory' });
    manager.injectedStore = store;
    manager.config = { provider: 'injected' as StorageConfig['provider'] };
    return manager;
  }

  async getStore(): Promise<IExecutionStore> {
    // Injected store path — initialize once then return
    if (this.injectedStore !== null) {
      if (!this.initialized) {
        await this.injectedStore.initialize();
        this.initialized = true;
        this.store = this.injectedStore;
      }
      return this.injectedStore;
    }

    // Normal factory path
    if (!this.store) {
      this.store = this.createStore();
      await this.store.initialize();
    }
    return this.store;
  }

  private createStore(): IExecutionStore {
    const tenantConfig = {
      ...this.config,
      connection: {
        ...this.config.connection,
        database: `${this.config.connection?.database || './workflow_data'}/${this.tenantId}`,
      },
    };

    switch (this.config.provider) {
      case 'memory':
        return new MemoryExecutionStore(tenantConfig);
      case 'file':
        return new FileExecutionStore(tenantConfig);
      case 'convex':
        if (!this.convexClient || !this.convexApi) {
          throw new Error('StorageManager requires convexDeps { client, api } when using Convex provider');
        }
        return new ConvexExecutionStore(this.tenantId, this.convexClient, this.convexApi, tenantConfig);
      case 'redis':
        return new RedisExecutionStore(this.tenantId, tenantConfig);
      case 'sqlite':
        return new SQLiteExecutionStore(this.tenantId, tenantConfig);
      case 'postgresql':
        logger.warn(`Storage provider "${this.config.provider}" is not yet implemented. Falling back to memory.`);
        return new MemoryExecutionStore(tenantConfig);
      default:
        logger.warn(`Unsupported storage provider "${this.config.provider}". Falling back to memory.`);
        return new MemoryExecutionStore(tenantConfig);
    }
  }

  getProvider(): string {
    return this.config.provider;
  }

  async close(): Promise<void> {
    if (this.store) {
      await this.store.close();
      this.store = null;
    }
  }

  async getStats(): Promise<StorageOperationResult<any>> {
    if (!this.store) {
      await this.getStore();
    }
    return this.store!.getStats();
  }

  async healthCheck(): Promise<StorageOperationResult<{ healthy: boolean; provider: string }>> {
    try {
      const store = await this.getStore();
      // Perform a simple operation to verify storage is accessible
      const stats = await store.getStats();

      return {
        success: stats.success,
        data: {
          healthy: stats.success,
          provider: this.config.provider
        },
        error: stats.error
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        data: {
          healthy: false,
          provider: this.config.provider
        }
      };
    }
  }

  async saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>> {
    const store = await this.getStore();
    return store.saveWorkflow(workflow);
  }

  async getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>> {
    const store = await this.getStore();
    return store.getWorkflow(workflowId);
  }
}

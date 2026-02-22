import { UUID } from './common';
import { WorkflowExecution, WorkflowDefinition } from './node';

/**
 * Persistence Types for AI-Native Workflow Engine
 * 
 * Following VISION.md principles:
 * - AI-Native: Optimized for AI-generated workflows with dynamic state management
 * - Service Agnostic: Storage backend abstraction with pluggable implementations
 * - Composable: Universal persistence patterns that work with any storage type
 * - Deterministic: Each persistence operation is explainable and atomic
 */

/**
 * Enhanced WorkflowExecution with persistence metadata
 * Extends base execution with checkpoint and recovery information
 */
export interface PersistentWorkflowExecution extends WorkflowExecution {
  /** Persistence metadata */
  persistence?: {
    /** Last checkpoint timestamp */
    lastCheckpoint?: number;
    /** Storage provider used */
    provider?: string;
    /** Version for optimistic locking */
    version?: number;
    /** Compression metadata if applied */
    compressed?: boolean;
  };

  /** Execution checkpoints for recovery */
  checkpoints?: ExecutionCheckpoint[];

  /** Audit trail of state changes */
  auditTrail?: AuditEntry[];
}

/**
 * Execution checkpoint for durable execution recovery
 * Captures workflow state at specific execution points
 */
export interface ExecutionCheckpoint {
  /** Unique checkpoint identifier */
  id: UUID;
  /** Execution ID this checkpoint belongs to */
  executionId: UUID;
  /** Node ID where checkpoint was created */
  nodeId: string;
  /** Timestamp when checkpoint was created */
  timestamp: number;
  /** Workflow state at checkpoint */
  state: {
    /** Current node being executed */
    currentNode?: string;
    /** Execution variables at checkpoint */
    variables: Record<string, any>;
    /** Node results up to checkpoint */
    results: Record<string, any>;
    /** Execution status */
    status: WorkflowExecution['status'];
  };
  /** Optional metadata for AI analysis */
  metadata?: {
    /** Execution duration up to checkpoint */
    duration?: number;
    /** Memory usage snapshot */
    memoryUsage?: number;
    /** Custom checkpoint labels */
    labels?: Record<string, string>;
  };
}

/**
 * Audit trail entry for execution tracking
 * Provides comprehensive execution history for AI analysis
 */
export interface AuditEntry {
  /** Unique audit entry ID */
  id: UUID;
  /** Execution ID this entry belongs to */
  executionId: UUID;
  /** Timestamp of the event */
  timestamp: number;
  /** Type of event */
  eventType: 'execution_started' | 'node_executed' | 'node_failed' | 'checkpoint_created' | 'execution_completed' | 'execution_failed' | 'execution_resumed' | 'approval_requested';
  /** Node ID if event is node-specific */
  nodeId?: string;
  /** Event details */
  details: {
    /** Previous state */
    before?: any;
    /** New state */
    after?: any;
    /** Event metadata */
    metadata?: Record<string, any>;
  };
}

/**
 * Execution query filters for storage retrieval
 * Enables efficient querying of stored executions
 */
export interface ExecutionFilters {
  /** Filter by workflow ID */
  workflowId?: UUID;
  /** Filter by execution status */
  status?: WorkflowExecution['status'] | WorkflowExecution['status'][];
  /** Filter by date range */
  dateRange?: {
    from?: Date;
    to?: Date;
  };
  /** Filter by node types used */
  nodeTypes?: string[];
  /** Text search in workflow names */
  search?: string;
  /** Pagination */
  pagination?: {
    offset: number;
    limit: number;
  };
  /** Sorting */
  sort?: {
    field: 'startedAt' | 'completedAt' | 'workflowId' | 'status';
    direction: 'asc' | 'desc';
  };
}

/**
 * Storage operation result
 * Standardized result format for all storage operations
 */
export interface StorageOperationResult<T = any> {
  /** Operation success status */
  success: boolean;
  /** Result data if successful */
  data?: T;
  /** Error message if failed */
  error?: string;
  /** Operation metadata */
  metadata?: {
    /** Operation duration in milliseconds */
    duration: number;
    /** Storage provider used */
    provider: string;
    /** Additional operation details */
    details?: Record<string, any>;
  };
}

/**
 * Batch operation for efficient bulk operations
 */
export interface BatchOperation {
  /** Operation type */
  operation: 'save' | 'update' | 'delete';
  /** Execution ID */
  executionId: UUID;
  /** Operation data */
  data?: Partial<PersistentWorkflowExecution>;
}

/**
 * Storage provider configuration
 * Universal configuration interface for all storage backends
 */
export interface StorageConfig {
  /** Storage provider type */
  provider: 'memory' | 'file' | 'convex' | 'redis' | 'sqlite' | 'postgresql';
  /** Provider-specific connection details */
  connection?: {
    /** Connection string or host */
    host?: string;
    /** Port number */
    port?: number;
    /** Database name or file path */
    database?: string;
    /** Authentication credentials */
    credentials?: {
      username?: string;
      password?: string;
      token?: string;
    };
    /** Connection options */
    options?: Record<string, any>;
  };
  /** Performance settings */
  performance?: {
    /** Connection pool size */
    poolSize?: number;
    /** Query timeout in milliseconds */
    timeout?: number;
    /** Enable compression */
    compression?: boolean;
    /** Batch size for bulk operations */
    batchSize?: number;
  };
  /** Retention policy */
  retention?: {
    /** Maximum age of executions in days */
    maxAge?: number;
    /** Maximum number of executions to keep */
    maxCount?: number;
    /** Auto-cleanup interval in hours */
    cleanupInterval?: number;
  };
}

/**
 * Storage provider statistics
 * Monitoring information for observability
 */
export interface StorageStats {
  /** Provider type */
  provider: string;
  /** Connection status */
  connected: boolean;
  /** Total executions stored */
  totalExecutions: number;
  /** Storage size in bytes */
  storageSize?: number;
  /** Performance metrics */
  performance: {
    /** Average operation latency in milliseconds */
    avgLatency: number;
    /** Operations per second */
    operationsPerSecond: number;
    /** Error rate percentage */
    errorRate: number;
  };
  /** Connection pool statistics */
  connectionPool?: {
    /** Active connections */
    active: number;
    /** Idle connections */
    idle: number;
    /** Maximum connections */
    max: number;
  };
}

/**
 * Migration operation for storage schema updates
 */
export interface StorageMigration {
  /** Migration version */
  version: string;
  /** Migration description */
  description: string;
  /** Migration function */
  migrate: (storage: IExecutionStore) => Promise<void>;
  /** Rollback function */
  rollback?: (storage: IExecutionStore) => Promise<void>;
}

/**
 * Core execution store interface for persistent workflow state management
 * 
 * Design principles from VISION.md:
 * - Service Agnostic: No dependency on specific storage implementations
 * - AI-Native: Optimized for AI-generated workflow patterns
 * - Composable: Universal interface that works with any storage backend
 * - Deterministic: Each operation is atomic and predictable
 * 
 * @example
 * ```typescript
 * const store = new FileExecutionStore({ basePath: './data' });
 * await store.save(execution);
 * const retrieved = await store.load(execution.id);
 * ```
 */
export interface IExecutionStore {
  /**
   * Saves a workflow execution to persistent storage
   * 
   * @param execution - The workflow execution to save
   * @returns Promise resolving to operation result
   */
  save(execution: PersistentWorkflowExecution): Promise<StorageOperationResult<void>>;

  /**
   * Saves a workflow definition to persistent storage
   * 
   * @param workflow - The workflow definition to save
   * @returns Promise resolving to operation result
   */
  saveWorkflow(workflow: WorkflowDefinition): Promise<StorageOperationResult<void>>;

  /**
   * Updates an existing workflow execution
   * 
   * @param executionId - ID of the execution to update
   * @param updates - Partial execution data to update
   * @returns Promise resolving to operation result
   */
  update(executionId: UUID, updates: Partial<PersistentWorkflowExecution>): Promise<StorageOperationResult<void>>;

  /**
   * Loads a workflow execution by ID
   * 
   * @param executionId - ID of the execution to load
   * @returns Promise resolving to execution or undefined if not found
   */
  load(executionId: UUID): Promise<StorageOperationResult<PersistentWorkflowExecution | undefined>>;

  /**
   * Loads a workflow definition by ID
   * 
   * @param workflowId - ID of the workflow to load
   * @returns Promise resolving to workflow or undefined if not found
   */
  getWorkflow(workflowId: string): Promise<StorageOperationResult<WorkflowDefinition | undefined>>;

  /**
   * Lists workflow executions with optional filtering
   * 
   * @param filters - Optional filters to apply
   * @returns Promise resolving to array of executions
   */
  list(filters?: ExecutionFilters): Promise<StorageOperationResult<PersistentWorkflowExecution[]>>;

  /**
   * Deletes a workflow execution
   * 
   * @param executionId - ID of the execution to delete
   * @returns Promise resolving to deletion success status
   */
  delete(executionId: UUID): Promise<StorageOperationResult<boolean>>;

  /**
   * Creates a checkpoint for an execution
   * 
   * @param checkpoint - Checkpoint data to save
   * @returns Promise resolving to operation result
   */
  saveCheckpoint(checkpoint: ExecutionCheckpoint): Promise<StorageOperationResult<void>>;

  /**
   * Retrieves checkpoints.
   * Can retrieve all checkpoints for a specific execution, or a single checkpoint by its ID.
   *
   * @param executionId - ID of the execution to retrieve checkpoints for. Can be null if checkpointId is provided.
   * @param checkpointId - Optional ID of a specific checkpoint to retrieve.
   * @returns Promise resolving to an array of checkpoints.
   */
  getCheckpoints(executionId?: UUID, checkpointId?: UUID): Promise<StorageOperationResult<ExecutionCheckpoint[]>>;

  /**
   * Adds an audit entry for an execution
   * 
   * @param entry - Audit entry to add
   * @returns Promise resolving to operation result
   */
  addAuditEntry(entry: AuditEntry): Promise<StorageOperationResult<void>>;

  /**
   * Retrieves audit trail for an execution
   * 
   * @param executionId - ID of the execution
   * @returns Promise resolving to array of audit entries
   */
  getAuditTrail(executionId: UUID): Promise<StorageOperationResult<AuditEntry[]>>;

  /**
   * Performs batch operations for efficiency
   * 
   * @param operations - Array of batch operations
   * @returns Promise resolving to operation results
   */
  batch(operations: BatchOperation[]): Promise<StorageOperationResult<StorageOperationResult[]>>;

  /**
   * Gets storage statistics for monitoring
   * 
   * @returns Promise resolving to storage statistics
   */
  getStats(): Promise<StorageOperationResult<StorageStats>>;

  /**
   * Performs storage cleanup based on retention policy
   * 
   * @returns Promise resolving to cleanup results
   */
  cleanup(): Promise<StorageOperationResult<{ deletedCount: number }>>;

  /**
   * Initializes the storage provider
   * 
   * @returns Promise resolving when initialization is complete
   */
  initialize(): Promise<StorageOperationResult<void>>;

  /**
   * Closes the storage provider connection
   * 
   * @returns Promise resolving when connection is closed
   */
  close(): Promise<StorageOperationResult<void>>;
}

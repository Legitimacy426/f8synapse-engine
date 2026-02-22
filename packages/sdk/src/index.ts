// ============================================================================
// @f8synapse/sdk — Public API for Synapse Workflow Engine
// ============================================================================

// Fluent workflow builder API (DX-01)
export { WorkflowBuilder, workflow } from './builder/WorkflowBuilder';

// Primary entry point — factory function
export { createWorkflowEngine } from '@f8synapse/engine';

// Core engine class (for typing engine instances)
export { WorkflowEngine } from '@f8synapse/engine';

// Node registry (for direct registry access)
export { NodeRegistry } from '@f8synapse/engine';

// ---- Ergonomic type aliases ----

// EngineOptions is the public name for EngineFactoryConfig
export type { EngineFactoryConfig as EngineOptions } from '@f8synapse/engine';

// NodePlugin is the public name for INodeImplementation
export type { INodeImplementation as NodePlugin } from '@f8synapse/engine';

// ---- Core types external developers need ----

export type {
  WorkflowDefinition,
  WorkflowExecution,
  NodeContext,
  NodeResult,
} from '@f8synapse/engine';

// ---- Port interfaces (for custom adapter authors) ----

export type {
  ISecretsAdapter,
  IEventBus,
  IExecutionStore,
  TenantContext,
} from '@f8synapse/engine';

// ---- Persistence types (for custom store implementors) ----

export type {
  PersistentWorkflowExecution,
  ExecutionCheckpoint,
  StorageOperationResult,
  StorageConfig,
} from '@f8synapse/engine';

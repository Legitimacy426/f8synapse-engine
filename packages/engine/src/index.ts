// Engine core
export { WorkflowEngine } from './engine/WorkflowEngine';
export { createWorkflowEngine } from './engine/factory';

// Concurrency and rate-limiting
export { Semaphore, ConcurrencyManager } from './engine/ConcurrencyManager';
export { RateLimitManager } from './engine/RateLimitManager';

// Node registry — needed by nodes-core and consumers
export { NodeRegistry } from './engine/NodeRegistry';
export type { INodeImplementation } from './engine/NodeRegistry';

// Workflow validation
export { WorkflowValidator } from './engine/WorkflowValidator';

// Port interfaces
export type {
  IAuthProvider,
  IWorkflowStore,
  IEventBus,
  IScheduler,
  ILogSink,
} from './engine/interfaces';

// Engine types
export type { WorkflowDefinition, WorkflowExecution, BaseNode, NodeContext, NodeResult, NodeDefinition, NodeConfigMap } from './types/node';
export type { UUID } from './types/common';
export type { ISecretsAdapter, TenantContext, EngineFactoryConfig, IMcpClientManager, IA2AClientManager } from './engine/types';
export type { ExecutionHooks } from './engine/ExecutionOrchestrator';
export type { WorkflowDefinitionV2, WorkflowDefinitionInput } from './types/workflow-schema';

// V1 migration utilities — helps consumers understand the V1 → V2 migration path
export { detectV1Workflow, throwIfV1, V1MigrationError } from './utils/v1-migration';

// Persistence
export { StorageManager } from './persistence/StorageManager';

// Persistence types — needed by adapter packages
export type {
  IExecutionStore,
  PersistentWorkflowExecution,
  ExecutionCheckpoint,
  AuditEntry,
  ExecutionFilters,
  StorageOperationResult,
  BatchOperation,
  StorageStats,
  StorageConfig,
} from './types/persistence';

// HTTP adapter type — needed by adapter packages referencing TenantContext.http
export type { IHttpAdapter } from './engine/adapters/http/fetch';

// Providers
export { ProviderRegistry } from './engine/providers/registry';
export { OpenAIAdapter } from './engine/providers/openai';
export { AnthropicAdapter } from './engine/providers/anthropic';
export { GeminiAdapter } from './engine/providers/gemini';
export { OpenRouterAdapter } from './engine/providers/openrouter';
export { FallbackAwareProvider } from './engine/providers/FallbackAwareProvider';
export type { ProviderFallbackEvent } from './engine/providers/FallbackAwareProvider';

// Secrets adapters
export { ConvexSecretsAdapter } from './engine/adapters/secrets/ConvexSecretsAdapter';
export { EnvSecretsAdapter } from './engine/adapters/secrets/env';
export { FallbackSecretsAdapter } from './engine/adapters/secrets/FallbackSecretsAdapter';
export type { SecretFallbackEvent } from './engine/adapters/secrets/FallbackSecretsAdapter';
export { InMemorySecretsAdapter } from './engine/adapters/secrets/memory';

// Utilities
export { logger, Logger } from './utils/logger';
export {
  validateURL,
  isLocalhost,
  isPrivateIP,
  isMetadataEndpoint,
  SSRFError,
  sanitizeInput,
  validateJSON,
  maskSensitive,
  RateLimiter,
  ValidationError,
} from './utils/security';

// Provider utilities — used by nodes-core
export { mapToOpenRouterModel } from './engine/providers/openrouter-models';
export type { AIProvider } from './engine/providers/openrouter-models';

// OpenTelemetry OTLP tracing helper — consumer-side SDK initialization
export { initializeOtlpTracing } from './observability/tracing/OtlpExporter';
export type { OtlpTracingConfig } from './observability/tracing/OtlpExporter';

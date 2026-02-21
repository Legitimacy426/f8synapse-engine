# Architecture

**Analysis Date:** 2026-02-21

## Pattern Overview

**Overall:** Layered, plugin-based architecture with tenant isolation and deterministic workflow execution. Core design follows AI-native principles: service-agnostic, composable, deterministic, and optimized for AI-generated workflows.

**Key Characteristics:**
- **Tenant Isolation**: Each WorkflowEngine instance is per-tenant, with complete isolation of state, storage, and configuration
- **Plugin Registry Pattern**: Node implementations registered dynamically via NodeRegistry; no tight coupling
- **Adapter-based Integration**: Pluggable adapters for storage, secrets, HTTP, and AI providers
- **Deterministic Execution**: Execution orchestrator with state checkpointing and resumability
- **Composable Nodes**: Universal workflow primitives that combine to form complex workflows
- **Error Resilience**: Built-in retry, timeout, and circuit breaker patterns per service (not per node instance)

## Layers

**Execution Layer (Orchestrator & Engine):**
- Purpose: Coordinates node execution, manages state flow, handles resilience patterns
- Location: `packages/engine/src/engine/ExecutionOrchestrator.ts`, `packages/engine/src/engine/WorkflowEngine.ts`
- Contains: ExecutionOrchestrator, WorkflowEngine, NodeRegistry, WorkflowValidator, CircuitBreakerRegistry
- Depends on: Node implementations, NodeRegistry, StorageManager, TenantContext, ErrorHandler, VariableResolver
- Used by: External consumers calling createWorkflowEngine()

**Node Implementation Layer (Plugins):**
- Purpose: Provides specific node types that implement INodeImplementation interface
- Location: `packages/nodes-core/src/nodes/*`, `packages/nodes-ai/src/nodes/ai/*`
- Contains: HttpRequestNode, DataTransformNode, ConditionalNode, LoopNode, ParallelNode, CodeNode, AiCompletionNode, etc.
- Depends on: NodeContext, NodeResult types, TenantContext for external calls
- Used by: NodeRegistry (registration), ExecutionOrchestrator (invocation)

**Persistence Layer:**
- Purpose: Durable execution state and checkpoint management
- Location: `packages/engine/src/persistence/StorageManager.ts`, `packages/engine/src/persistence/*.ts`
- Contains: StorageManager (factory), MemoryExecutionStore, FileExecutionStore, ConvexExecutionStore, RedisExecutionStore, SQLiteExecutionStore
- Depends on: IExecutionStore interface, PersistentWorkflowExecution types, StorageConfig
- Used by: WorkflowEngine, adapters for durability

**Adapter Layer (Secrets, HTTP, Providers):**
- Purpose: External service integrations and configuration isolation
- Location: `packages/engine/src/engine/adapters/*`, `packages/engine/src/engine/providers/*`
- Contains: SecretsAdapters (Env, Memory, Convex, Fallback), HttpAdapter (Fetch), ProviderRegistry (OpenAI, Anthropic, Gemini, OpenRouter)
- Depends on: TenantContext, ISecretsAdapter interface, environment variables
- Used by: TenantContext injection into nodes, ExecutionOrchestrator for external calls

**Utility Layer:**
- Purpose: Cross-cutting concerns (logging, validation, variable resolution)
- Location: `packages/engine/src/utils/*`, `packages/engine/src/observability/*`
- Contains: Logger, VariableResolver, ErrorHandler, MetricsCollector, TracingManager, HealthMonitor
- Depends on: Types, TenantContext for correlation
- Used by: All layers

**Public API Layer (SDK):**
- Purpose: Ergonomic type aliases and exports for external developers
- Location: `packages/sdk/src/index.ts`
- Contains: Re-exports from @f8synapse/engine with public naming (EngineOptions, NodePlugin)
- Depends on: @f8synapse/engine (transitive dependency)
- Used by: Consumer applications

## Data Flow

**Workflow Execution Lifecycle:**

1. **Initialization**
   - Consumer calls `createWorkflowEngine(tenantContext, config)` → factory.ts
   - Factory creates NodeRegistry, ExecutionOrchestrator, WorkflowValidator, StorageManager with tenant-scoped dependencies
   - Returns WorkflowEngine instance

2. **Workflow Submission**
   - Consumer calls `engine.executeWorkflow(workflowDefinition, inputs, options)`
   - WorkflowEngine.normalizeWorkflow() → supports V1, V2, and internal schema
   - WorkflowEngine.validateInputs() → schema validation against NodeRegistry
   - Generates executionId, workflowId, creates PersistentWorkflowExecution object

3. **Execution**
   - ExecutionOrchestrator.executeWorkflow() → enters execution loop from startNode
   - For each node:
     a. beforeNode hook (optional, for checkpoint creation)
     b. NodeRegistry.get(nodeType) → retrieves INodeImplementation
     c. VariableResolver.resolveVariables() → interpolate variables in node config
     d. Execute node with resilience: ErrorHandler + TimeoutHandler + retry logic
     e. CircuitBreakerRegistry checks per-service health (not per-node-instance)
     f. afterNode hook (optional)
     g. Route to next node based on nodeResult.nextNode
   - Parallel execution: ParallelNode groups independent paths, executes concurrently

4. **State Persistence**
   - StorageManager wraps IExecutionStore (chosen at factory time)
   - After each node: execution state checkpointed if enableCheckpoints=true
   - ExecutionCheckpoint stores: nodeId, results, variables, timestamps
   - On failure: can resumeFromCheckpoint(UUID) to resume from saved state

5. **Completion**
   - Execution loop ends when currentNode reaches EndNode or error occurs
   - WorkflowExecution returned with final status, results, nodeErrors[], warnings[]
   - Audit trail stored in IExecutionStore.saveAuditEntry()

**State Management:**
- **WorkflowExecution**: In-memory representation of current execution state
- **PersistentWorkflowExecution**: Durable version persisted to IExecutionStore
- **Variables**: Immutable during node execution (resolved from context + previousResults)
- **Results**: Accumulated in results map keyed by nodeId
- **Context Passing**: NodeContext carries workflowId, executionId, variables, previousResults

## Key Abstractions

**INodeImplementation:**
- Purpose: Protocol that all node types must implement
- Examples: `packages/nodes-core/src/nodes/data/HttpRequestNode.ts`, `packages/nodes-ai/src/nodes/ai/AiCompletionNode.ts`
- Pattern: execute(config, context, tenantContext?) → Promise<NodeResult>; optional validate()
- Key: Service-agnostic, declarative config, async execution

**IExecutionStore:**
- Purpose: Persistence abstraction for workflow state and checkpoints
- Examples: MemoryExecutionStore, ConvexExecutionStore, RedisExecutionStore, FileExecutionStore
- Pattern: initialize(), saveExecution(), getExecution(), getCheckpoint(), saveCheckpoint()
- Key: Tenant-scoped, supports querying, batching, and audit trails

**ISecretsAdapter:**
- Purpose: Secrets retrieval abstraction for different providers
- Examples: InMemorySecretsAdapter, EnvSecretsAdapter, ConvexSecretsAdapter
- Pattern: getSecret(tenantId, key, defaultValue?) → Promise<string | undefined>
- Key: Tenant-scoped, multiple implementations via fallback pattern

**TenantContext:**
- Purpose: Per-tenant configuration and service registry
- Contains: tenantId, secretsAdapter, http, providers (ProviderRegistry), optional custom metadata
- Pattern: Injected into all components that need tenant-specific data
- Key: Enables multi-tenant execution with complete isolation

**NodeRegistry:**
- Purpose: Service-agnostic node type management
- Pattern: register(node: INodeImplementation), get(type) → INodeImplementation
- Key: Supports plugin discovery, dynamic registration, forward references

## Entry Points

**createWorkflowEngine(tenantContext, config):**
- Location: `packages/engine/src/engine/factory.ts`
- Triggers: Application startup, new tenant initialization
- Responsibilities:
  - Validates tenantContext
  - Creates/configures NodeRegistry with custom nodes
  - Creates/configures ProviderRegistry with AI providers
  - Creates StorageManager with chosen persistence provider
  - Creates ExecutionOrchestrator and WorkflowValidator
  - Returns ready-to-use WorkflowEngine

**WorkflowEngine.executeWorkflow(definition, inputs, options):**
- Location: `packages/engine/src/engine/WorkflowEngine.ts`
- Triggers: Workflow submission (manual or scheduled)
- Responsibilities:
  - Normalizes workflow schema (V1/V2/internal)
  - Validates against NodeRegistry and schema
  - Creates execution context
  - Optionally resumes from checkpoint
  - Delegates to ExecutionOrchestrator
  - Returns WorkflowExecution with results/errors

**ExecutionOrchestrator.executeWorkflow(workflow, execution):**
- Location: `packages/engine/src/engine/ExecutionOrchestrator.ts`
- Triggers: Called by WorkflowEngine.executeWorkflow()
- Responsibilities:
  - Executes nodes in order (respecting next routing)
  - Handles parallel execution via DAG analysis
  - Applies resilience patterns (retry, timeout, circuit breaker)
  - Invokes hooks for state management
  - Accumulates results and errors
  - Manages variable resolution and context threading

**NodeRegistry.get(type):**
- Location: `packages/engine/src/engine/NodeRegistry.ts`
- Triggers: ExecutionOrchestrator needs node implementation
- Responsibilities:
  - Looks up registered node type
  - Returns INodeImplementation or throws
  - Supports dynamic plugin discovery

## Error Handling

**Strategy:** Multi-level error handling with categorization and recovery suggestions. Errors propagated upward with context preservation.

**Patterns:**

1. **Node-Level Errors:**
   - Caught by ExecutionOrchestrator.executeNode()
   - ErrorHandler.categorizeError() classifies as TRANSIENT, AUTH, RESOURCE, or PERMANENT
   - Resilience applied: TimeoutHandler, retry loop with exponential backoff
   - If unrecoverable: logged, added to execution.nodeErrors[], and onError routing applied

2. **Service-Level Circuit Breakers:**
   - CircuitBreakerRegistry manages per-service (not per-node-instance) circuit breaker state
   - Prevents cascading failures: after N consecutive failures, requests fail fast
   - Shared across all node instances of same service type

3. **Validation Errors:**
   - WorkflowValidator.validateWorkflow() catches schema/reference errors before execution
   - NodeRegistry validation (does node type exist?)
   - Node-specific validate() hook for config validation

4. **Execution Context Errors:**
   - Variable resolution failures (VariableResolver)
   - Missing required fields in node config
   - Type mismatches in inputs

**Error Information Captured:**
- NodeError: nodeId, nodeType, error message, category, timestamp, recoverable flag, recovery suggestions
- Stored in execution.nodeErrors[] array for post-execution analysis

## Cross-Cutting Concerns

**Logging:**
- Framework: Custom Logger with structured logging (correlation IDs, context)
- Location: `packages/engine/src/utils/logger.ts`
- Pattern: logger.info/warn/error/debug with LogContext metadata
- Structured format: correlationId, tenantId, executionId, nodeId, service, component, operation

**Validation:**
- WorkflowValidator: Schema structure, node references, cycles
- NodeRegistry.validate(): Node type existence
- INodeImplementation.validate(): Node-specific config (optional)
- Zod schemas: Used in nodes-ai for AI provider configs

**Authentication/Authorization:**
- Handled by ISecretsAdapter abstraction
- TenantContext carries tenant-specific secrets
- Node implementations call tenantContext.secretsAdapter.getSecret()
- Fallback pattern: try primary, fall back to secondary provider

**Resilience:**
- Retry policy: exponential backoff with jitter, configurable per node
- Timeout policy: execution timeout, graceful cleanup timeout
- Circuit breaker: per-service, not per-node instance
- Configurations in ResilienceConfig type, applied per NodeDefinition

---

*Architecture analysis: 2026-02-21*

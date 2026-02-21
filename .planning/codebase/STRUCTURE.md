# Codebase Structure

**Analysis Date:** 2026-02-21

## Directory Layout

```
f8synapse-engine/
├── packages/
│   ├── engine/                 # Core execution engine and types
│   │   ├── src/
│   │   │   ├── index.ts                    # Main export barrel
│   │   │   ├── engine/                     # Orchestration and coordination
│   │   │   │   ├── WorkflowEngine.ts       # Main public API
│   │   │   │   ├── factory.ts              # Tenant-scoped engine factory
│   │   │   │   ├── NodeRegistry.ts         # Plugin management
│   │   │   │   ├── ExecutionOrchestrator.ts # Execution coordination
│   │   │   │   ├── WorkflowValidator.ts    # Workflow schema validation
│   │   │   │   ├── CircuitBreaker.ts       # Service-level resilience
│   │   │   │   ├── ErrorHandler.ts         # Error categorization
│   │   │   │   ├── types.ts                # EngineFactoryConfig, TenantContext
│   │   │   │   ├── interfaces/             # Port abstractions
│   │   │   │   ├── adapters/               # Pluggable integrations
│   │   │   │   │   ├── secrets/            # Secret provider adapters
│   │   │   │   │   │   ├── env.ts
│   │   │   │   │   │   ├── memory.ts
│   │   │   │   │   │   ├── ConvexSecretsAdapter.ts
│   │   │   │   │   │   └── FallbackSecretsAdapter.ts
│   │   │   │   │   └── http/               # HTTP client adapter
│   │   │   │   │       └── fetch.ts
│   │   │   │   └── providers/              # AI provider adapters
│   │   │   │       ├── registry.ts         # ProviderRegistry
│   │   │   │       ├── openai.ts
│   │   │   │       ├── anthropic.ts
│   │   │   │       ├── gemini.ts
│   │   │   │       ├── openrouter.ts
│   │   │   │       ├── openrouter-models.ts
│   │   │   │       └── FallbackAwareProvider.ts
│   │   │   ├── types/                      # Type definitions
│   │   │   │   ├── index.ts                # Re-exports all types
│   │   │   │   ├── node.ts                 # WorkflowDefinition, NodeDefinition, etc.
│   │   │   │   ├── common.ts               # UUID, LogLevel, etc.
│   │   │   │   ├── resilience.ts           # RetryPolicy, TimeoutPolicy, etc.
│   │   │   │   ├── persistence.ts          # IExecutionStore, PersistentWorkflowExecution
│   │   │   │   ├── observability.ts        # Metrics, tracing types
│   │   │   │   ├── workflow-schema.ts      # V1, V2 workflow schemas
│   │   │   │   └── constants.ts            # NodeTypes enum, defaults
│   │   │   ├── persistence/                # Storage implementations
│   │   │   │   ├── StorageManager.ts       # Factory for storage backends
│   │   │   │   ├── MemoryExecutionStore.ts # In-memory store
│   │   │   │   ├── FileExecutionStore.ts   # File-based store
│   │   │   │   ├── RedisExecutionStore.ts  # Redis-backed store
│   │   │   │   ├── SQLiteExecutionStore.ts # SQLite-backed store
│   │   │   │   └── ConvexExecutionStore.ts # Convex backend store
│   │   │   ├── utils/                      # Shared utilities
│   │   │   │   ├── logger.ts               # Structured logging
│   │   │   │   ├── VariableResolver.ts     # Variable interpolation
│   │   │   │   ├── validation.ts           # Zod schema validators
│   │   │   │   ├── security.ts             # Security utilities
│   │   │   │   ├── uuid.ts                 # UUID generation
│   │   │   │   ├── workflowLogger.ts       # Per-workflow logger
│   │   │   │   ├── PathValidator.ts        # Node reference validation
│   │   │   │   └── index.ts                # Re-exports
│   │   │   ├── observability/              # Telemetry
│   │   │   │   ├── ObservabilityManager.ts
│   │   │   │   ├── metrics/                # Metrics collection
│   │   │   │   │   └── MetricsCollector.ts
│   │   │   │   ├── tracing/                # Distributed tracing
│   │   │   │   │   └── TracingManager.ts
│   │   │   │   └── health/                 # Health checks
│   │   │   │       └── HealthMonitor.ts
│   │   │   ├── config/                     # Configuration
│   │   │   │   └── env.ts                  # Environment loading
│   │   │   └── __tests__/                  # Test files
│   │   │       ├── ExecutionOrchestrator.test.ts
│   │   │       ├── ErrorHandler.test.ts
│   │   │       ├── CircuitBreaker.test.ts
│   │   │       └── VariableResolver.test.ts
│   │   ├── dist/                           # Built output (generated)
│   │   ├── package.json                    # @f8synapse/engine
│   │   └── tsconfig.json
│   │
│   ├── nodes-core/                         # Core (non-AI) node implementations
│   │   ├── src/
│   │   │   ├── index.ts                    # createConfiguredNodeRegistry()
│   │   │   └── nodes/                      # Node implementations by category
│   │   │       ├── data/                   # Data operations
│   │   │       │   ├── HttpRequestNode.ts
│   │   │       │   └── DataTransformNode.ts
│   │   │       ├── logic/                  # Control flow
│   │   │       │   ├── ConditionalNode.ts
│   │   │       │   ├── LoopNode.ts
│   │   │       │   ├── SwitchNode.ts
│   │   │       │   └── ParallelNode.ts
│   │   │       ├── execution/              # Code execution
│   │   │       │   └── CodeNode.ts
│   │   │       ├── utility/                # Utilities
│   │   │       │   ├── AssertNode.ts
│   │   │       │   ├── SetNode.ts
│   │   │       │   ├── LogNode.ts
│   │   │       │   ├── WaitNode.ts
│   │   │       │   ├── EndNode.ts
│   │   │       │   ├── TextProcessNode.ts
│   │   │       │   └── TemplateRenderNode.ts
│   │   │       ├── workflow/               # Workflow composition
│   │   │       │   └── SubworkflowNode.ts
│   │   │       └── integration/            # External integrations
│   │   │           ├── QueuePublishNode.ts
│   │   │           └── QueueConsumeNode.ts
│   │   ├── dist/                           # Built output (generated)
│   │   ├── package.json                    # @f8synapse/nodes-core
│   │   └── tsconfig.json
│   │
│   ├── nodes-ai/                           # AI-specific node implementations
│   │   ├── src/
│   │   │   ├── index.ts                    # registerAiNodes(), createConfiguredAiNodeRegistry()
│   │   │   └── nodes/
│   │   │       └── ai/                     # AI operations
│   │   │           ├── AiCompletionNode.ts
│   │   │           ├── LlmNode.ts
│   │   │           ├── LangChainNode.ts
│   │   │           ├── AgentNode.ts
│   │   │           └── VectorSearchNode.ts
│   │   ├── dist/                           # Built output (generated)
│   │   ├── package.json                    # @f8synapse/nodes-ai (with LangChain, OpenAI, Anthropic deps)
│   │   └── tsconfig.json
│   │
│   ├── adapter-memory/                     # In-memory storage adapter
│   │   ├── src/
│   │   │   ├── index.ts                    # Re-export store classes
│   │   │   ├── MemoryExecutionStore.ts     # In-memory IExecutionStore impl
│   │   │   └── InMemorySecretsAdapter.ts   # In-memory secrets impl
│   │   ├── dist/                           # Built output (generated)
│   │   ├── package.json                    # @f8synapse/adapter-memory
│   │   └── tsconfig.json
│   │
│   ├── adapter-convex/                     # Convex backend adapter
│   │   ├── src/
│   │   │   ├── index.ts                    # Re-export store classes
│   │   │   ├── ConvexExecutionStore.ts     # Convex IExecutionStore impl
│   │   │   └── ConvexSecretsAdapter.ts     # Convex secrets impl
│   │   ├── dist/                           # Built output (generated)
│   │   ├── package.json                    # @f8synapse/adapter-convex (with convex peer dep)
│   │   └── tsconfig.json
│   │
│   └── sdk/                                # Public SDK (thin wrapper over engine)
│       ├── src/
│       │   ├── index.ts                    # Public API with ergonomic aliases
│       │   └── __typetest.ts               # Type assertion tests
│       ├── dist/                           # Built output (generated)
│       ├── package.json                    # @f8synapse/sdk
│       └── tsconfig.json
│
├── tsconfig.json                           # Root TypeScript config
├── package.json                            # Monorepo root (pnpm workspaces)
├── pnpm-workspace.yaml                     # Workspace config
├── turbo.json                              # Turborepo build pipeline
├── .nvmrc                                  # Node version
└── .planning/
    └── codebase/                           # Codebase analysis documents
        ├── ARCHITECTURE.md
        ├── STRUCTURE.md
        ├── CONVENTIONS.md (quality focus)
        ├── TESTING.md (quality focus)
        ├── STACK.md (tech focus)
        └── INTEGRATIONS.md (tech focus)
```

## Directory Purposes

**packages/engine/src/engine/:**
- Purpose: Core workflow execution engine with orchestration, validation, and resilience
- Key responsibility: Node coordination, state management, error handling
- Public API: WorkflowEngine, createWorkflowEngine(), NodeRegistry, ExecutionOrchestrator
- Consumer entry point: factory.ts createWorkflowEngine()

**packages/engine/src/types/:**
- Purpose: Shared type definitions for entire system
- Exported by: Main engine barrel (index.ts) and re-exported by SDK
- Key types: WorkflowDefinition, NodeDefinition, NodeContext, NodeResult, ResilienceConfig, PersistentWorkflowExecution
- Usage: Imported by node implementations, consumer code, adapters

**packages/engine/src/persistence/:**
- Purpose: Durable storage abstraction and implementations
- Key abstraction: IExecutionStore interface
- Implementations: Memory, File, Convex, Redis, SQLite
- Factory: StorageManager chooses implementation based on config

**packages/engine/src/utils/:**
- Purpose: Cross-cutting utilities used throughout engine
- Key classes: Logger (structured logging), VariableResolver (interpolation), ErrorHandler (categorization)
- Scope: Engine-specific only (not node-specific)

**packages/nodes-core/src/nodes/:**
- Purpose: Production-ready node implementations for common workflows
- Organization: Categorized by function (data, logic, execution, utility, workflow, integration)
- Pattern: Each node is separate file implementing INodeImplementation
- Public API: createConfiguredNodeRegistry() factory in index.ts

**packages/nodes-ai/src/nodes/ai/:**
- Purpose: AI-specific node implementations using LLM providers
- Key nodes: AiCompletionNode (direct API calls), LangChainNode (LangChain integration), LlmNode (abstracted), AgentNode (agentic)
- Dependencies: LangChain, OpenAI, Anthropic, Pinecone
- Public API: registerAiNodes(), createConfiguredAiNodeRegistry() in index.ts

**packages/adapter-memory/:**
- Purpose: In-memory implementations for development/testing
- Contains: MemoryExecutionStore (fast, volatile), InMemorySecretsAdapter
- No production persistence; resets on process restart

**packages/adapter-convex/:**
- Purpose: Convex backend integration for production persistence
- Contains: ConvexExecutionStore (Convex database), ConvexSecretsAdapter (Convex secrets)
- Requires: convex peer dependency for Convex API client
- Designed for: Production use with Convex infrastructure

**packages/sdk/:**
- Purpose: Thin public API wrapper over engine with ergonomic naming
- Contains: Re-exports from @f8synapse/engine with type aliases (EngineOptions, NodePlugin)
- Not independent; depends on @f8synapse/engine as single source of truth

## Key File Locations

**Entry Points:**
- `packages/engine/src/engine/factory.ts`: createWorkflowEngine() — create tenant-scoped engine
- `packages/engine/src/engine/WorkflowEngine.ts`: executeWorkflow() — submit workflow
- `packages/nodes-core/src/index.ts`: createConfiguredNodeRegistry() — get pre-built node registry
- `packages/nodes-ai/src/index.ts`: registerAiNodes(), createConfiguredAiNodeRegistry() — AI node setup

**Configuration:**
- `packages/engine/src/engine/types.ts`: EngineFactoryConfig, TenantContext (per-tenant setup)
- `packages/engine/src/config/env.ts`: Environment variable loading
- `packages/engine/src/types/constants.ts`: NodeTypes enum, default resilience configs

**Core Logic:**
- `packages/engine/src/engine/ExecutionOrchestrator.ts`: Node execution loop, parallel execution, routing
- `packages/engine/src/engine/NodeRegistry.ts`: Plugin registration and lookup
- `packages/engine/src/engine/WorkflowValidator.ts`: Schema and reference validation
- `packages/engine/src/engine/CircuitBreaker.ts`: Per-service failure detection
- `packages/engine/src/utils/VariableResolver.ts`: Variable interpolation in configs

**Testing:**
- `packages/engine/src/__tests__/`: Test files (ExecutionOrchestrator.test.ts, ErrorHandler.test.ts, etc.)
- Pattern: Co-located with source files

## Naming Conventions

**Files:**
- Node implementations: `[Descriptive]Node.ts` (e.g., HttpRequestNode.ts, ConditionalNode.ts)
- Adapters: `[Provider][Adapter].ts` (e.g., ConvexSecretsAdapter.ts, EnvSecretsAdapter.ts)
- Stores: `[Provider]ExecutionStore.ts` (e.g., MemoryExecutionStore.ts, ConvexExecutionStore.ts)
- Managers: `[Domain]Manager.ts` (e.g., StorageManager.ts, ObservabilityManager.ts)
- Test files: `[Source].test.ts` or `[Source].spec.ts`

**Directories:**
- Node categories: `[category]s/` plural (data, logic, execution, utility, workflow, integration, ai)
- Adapters: `adapters/[type]/` (secrets, http)
- Providers: `providers/` (openai, anthropic, gemini, openrouter)
- Types: `types/` (centralized, re-exported)
- Utilities: `utils/` (cross-cutting, lower-level)
- Observability: `observability/[domain]/` (metrics, tracing, health)

**Classes:**
- PascalCase: WorkflowEngine, NodeRegistry, ExecutionOrchestrator
- Suffixes: Manager (StorageManager), Handler (ErrorHandler), Adapter (SecretsAdapter), Provider (OpenAIAdapter), Registry (NodeRegistry, ProviderRegistry)

**Interfaces:**
- PascalCase with I prefix: INodeImplementation, IExecutionStore, ISecretsAdapter, IHttpAdapter
- Exported from interfaces/ folder (packages/engine/src/engine/interfaces/)

**Types:**
- PascalCase: NodeContext, NodeResult, WorkflowDefinition, TenantContext
- Suffixes: Config (StorageConfig, EngineFactoryConfig), Result (StorageOperationResult), Entry (AuditEntry, LogEntry)

## Where to Add New Code

**New Node Implementation:**
- Core node (non-AI): `packages/nodes-core/src/nodes/[category]/[Name]Node.ts`
- AI node: `packages/nodes-ai/src/nodes/ai/[Name]Node.ts`
- Implement INodeImplementation interface
- Add factory in corresponding package's index.ts
- Register in pre-built registry factory (createConfiguredNodeRegistry or registerAiNodes)
- Example: To add a WebSocket node, create `packages/nodes-core/src/nodes/data/WebSocketNode.ts`

**New Storage Backend:**
- Implementation: `packages/engine/src/persistence/[Provider]ExecutionStore.ts`
- Implement IExecutionStore interface
- Update StorageManager.createStore() with new case
- Can also create new adapter package: `packages/adapter-[name]/`

**New Secrets Provider:**
- Implementation: `packages/engine/src/engine/adapters/secrets/[Provider]SecretsAdapter.ts`
- Implement ISecretsAdapter interface
- Optional fallback wrapper: `FallbackSecretsAdapter` pattern
- Inject via TenantContext in factory or provide in EngineFactoryConfig

**New AI Provider:**
- Implementation: `packages/engine/src/engine/providers/[name].ts`
- Implement provider API wrapper
- Register in ProviderRegistry in factory.ts
- Can be referenced by AI nodes (LlmNode, AiCompletionNode)
- Example structure: see openai.ts, anthropic.ts

**New Utility:**
- Shared utility: `packages/engine/src/utils/[Name].ts`
- Node-specific helper: `packages/nodes-[category]/src/nodes/[category]/[Name]Util.ts`
- Export from utils/index.ts if cross-package usage expected

**New Type Definition:**
- Add to relevant file in `packages/engine/src/types/`:
  - Workflow/node types: types/node.ts
  - Common types: types/common.ts
  - Resilience types: types/resilience.ts
  - Persistence types: types/persistence.ts
  - Observability types: types/observability.ts
- Re-export from types/index.ts

**New Adapter Package:**
- Location: `packages/adapter-[name]/`
- Structure: Match adapter-memory or adapter-convex
- Exports: Implementation classes
- Dependencies: Only @f8synapse/engine (workspace:*)
- Package name: @f8synapse/adapter-[name]

## Special Directories

**packages/engine/src/__tests__/:**
- Purpose: Test files for core engine components
- Generated: No (committed to repo)
- Pattern: Jest/Vitest test files for ExecutionOrchestrator, ErrorHandler, CircuitBreaker, VariableResolver
- Run with: `pnpm test` (from workspace root)

**dist/:**
- Purpose: Compiled JavaScript output (ESM and CJS)
- Generated: Yes (built from src/)
- Committed: No (in .gitignore)
- Created by: `pnpm build` using tsdown compiler
- Contains: .mjs, .cjs, .d.mts, .d.cts files for dual-module support

**.planning/codebase/:**
- Purpose: GSD planning and analysis documents
- Generated: Yes (by GSD agents)
- Committed: Yes (team reference)
- Contains: ARCHITECTURE.md, STRUCTURE.md, CONVENTIONS.md, TESTING.md, STACK.md, INTEGRATIONS.md

---

*Structure analysis: 2026-02-21*

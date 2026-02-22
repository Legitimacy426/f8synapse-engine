# F8 Synapse Engine - Technical Assessment

**Date:** February 21, 2026

---

## Overall Grade: B- (Architecturally strong, execution gaps)

---

## Architecture Overview

```
@f8synapse/engine (core)
  - WorkflowEngine         -- Main orchestration class, per-tenant
  - ExecutionOrchestrator   -- Node execution logic (sequential + DAG parallel)
  - NodeRegistry            -- Plugin registry for node types
  - WorkflowValidator       -- Schema validation
  - CircuitBreaker          -- Service protection (circuit breaker pattern)
  - ErrorHandler            -- Error categorization, retry logic
  - StorageManager          -- Pluggable persistence abstraction
  - ProviderRegistry        -- AI provider management
  - ObservabilityManager    -- Metrics, tracing, health (partially implemented)

@f8synapse/nodes-core (17 node types)
  - Data: HttpRequest, DataTransform
  - Logic: Conditional, Loop, Switch, Parallel (stub)
  - Utility: TextProcess, TemplateRender, Wait, Assert, Set, Log, End
  - Execution: Code (sandboxed via isolated-vm)
  - Integration: QueuePublish, QueueConsume
  - Workflow: Subworkflow

@f8synapse/nodes-ai (5 node types)
  - AiCompletion, Llm, LangChain, Agent, VectorSearch

@f8synapse/adapter-convex   -- Convex persistence + secrets
@f8synapse/adapter-memory   -- In-memory persistence + secrets
@f8synapse/sdk              -- Ergonomic re-exports
```

### What's Good About the Architecture
- Clean interface-driven design (IExecutionStore, ISecretsAdapter, IEventBus, IScheduler)
- Proper dependency direction (nodes -> engine, adapters -> engine, never reverse)
- Factory pattern for tenant-scoped engine creation
- Plugin registry enables third-party node packages
- Hexagonal architecture principles (ports and adapters)

### What's Problematic
- Engine package contains persistence implementations that should be in adapter packages
- Circular reference: `tenantContext.engine = engine` (needed for SubworkflowNode)
- Observability is built but not wired into execution path

---

## Report Card

### 1. TypeScript Usage: B+
**Good:**
- `strict: true` in tsconfig
- `NodeDefinition<T>` with `NodeConfigMap` for declaration merging -- nice extensibility pattern
- Zod v4 for runtime validation
- Proper dual ESM/CJS exports

**Bad:**
- Pervasive `any` at data boundaries: `TenantContext.convexClient?: any`, `getStorageStats(): Promise<any>`, `getExecutionAuditTrail(): Promise<any[]>`
- `Record<string, any>` is the de-facto type for node configs and variables -- engine core is effectively untyped at the data layer

### 2. Error Handling: B
**Good:**
- `ErrorHandler` with categorization (TRANSIENT/PERMANENT/AUTH/RESOURCE/UNKNOWN)
- Retry with exponential backoff + jitter correctly implemented
- Multi-layered error strategy in `WorkflowEngine.executeWorkflow`: fail-fast on initial persistence, resilient during execution, strict on final state

**Bad:**
- `resumeFromCheckpoint` (line 620) unconditionally sets `status = 'completed'` after `executeNode`, ignoring `completed_with_errors` -- inconsistent with main execution path

### 3. Test Coverage: D
**Existing tests (4 files):**
- `CircuitBreaker.test.ts` -- 18 tests, well-structured
- `ErrorHandler.test.ts` -- 24 tests, thorough
- `ExecutionOrchestrator.test.ts` -- 15 tests, covers core paths
- `VariableResolver.test.ts` -- comprehensive

**Zero tests for:**
- WorkflowEngine (the central class)
- StorageManager and all persistence stores
- WorkflowValidator
- All 16 core nodes
- All 5 AI nodes
- All adapter packages
- SDK
- ObservabilityManager
- Security utilities
- Factory function

The tests that exist are well-written. But 4 files out of ~70 source files is ~6% coverage.

### 4. Security: D+

#### CRITICAL: Remote Code Execution in AgentNode
**File:** `packages/nodes-ai/src/nodes/ai/AgentNode.ts`, line 173
```typescript
const func = new Function('input', 'context', toolConfig.implementation);
const result = await func(input, context);
```
- Executes arbitrary user-provided code in the HOST PROCESS
- No sandboxing, no restrictions
- Full access to `process.env`, filesystem, network, child_process
- An attacker defining a tool implementation string can compromise the entire server
- **This MUST be fixed before any production or public use.**

#### Other Security Issues
| Issue | Severity | File |
|-------|----------|------|
| `Math.random()` for UUIDs | Medium | `utils/uuid.ts` |
| `process.env.NEXT_PUBLIC_APP_URL` leaked in HTTP headers | Low | AgentNode.ts |
| `EnvSecretsAdapter` shares secrets across tenants | Medium | `adapters/secrets/env.ts` |
| SSRF protection exists but unclear if HttpRequestNode uses it | Medium | `security.ts` vs `HttpRequestNode.ts` |

#### What's Done Right
- CodeNode uses `isolated-vm` with memory limits (proper sandboxing)
- VariableResolver blocks prototype pollution (`__proto__`, `constructor`)
- Path validation utility exists
- Per-tenant secret isolation design

### 5. Code Quality: B

#### Good Patterns
- Execution hooks (beforeNode/afterNode) instead of monkey-patching
- Circuit breaker state machine with half-open recovery
- Tenant context propagation throughout the call chain
- Structured logging with context

#### Issues
- Significant code duplication: `resolveValue` exists in both `ExecutionOrchestrator.ts` (~155 lines) and `VariableResolver.ts` (~30 lines)
- `isHttpRequestResult` duck-typing duplicated in both files
- V1-to-V2 workflow normalization adds complexity for no clear user benefit

### 6. Package Publishing: B+
**Good:**
- tsdown for dual ESM/CJS with type declarations
- publint check in all packages
- Proper conditional exports in package.json
- `files: ["dist"]` to avoid publishing source
- Changesets for versioning
- GitHub Actions for CI/CD (CI and release workflows)

**Issues:**
- Engine package marks `ioredis`/`sqlite3` as external but they're not listed as optional/peer deps -- consumers get silent runtime errors
- `nodes-core` has `ioredis` as a dependency but only 2 of 16 nodes use it -- should be optional/peer

### 7. DAG Execution: C+
- Dependency analysis and parallel execution is implemented
- Correctly detects linear vs. DAG workflows
- **Race condition:** Parallel nodes mutate shared `execution.results` and `execution.variables` via `Promise.all` with no synchronization
- `execution.currentNode` becomes meaningless in parallel mode

### 8. AI Provider Integration: A-
- Support for OpenAI, Anthropic, Gemini, OpenRouter
- Automatic fallback to OpenRouter when primary provider fails
- Runtime error-triggered fallback (not just missing keys)
- Proper detection of rate limits, auth failures, service unavailable
- Token-level model mapping for OpenRouter (e.g., `gpt-4o` -> `openai/gpt-4o`)
- This is genuinely one of the strongest parts of the codebase

---

## Codebase Metrics

| Metric | Value |
|--------|-------|
| Total TypeScript files | ~102 |
| Lines of code (estimate) | ~12,000-15,000 |
| Node types | 22 (17 core + 5 AI) |
| Test files | 4 |
| Test count | ~57 |
| Persistence backends | 5 |
| AI providers | 4 (+OpenRouter for 12K+ models) |
| npm packages | 6 |
| Package versions | 0.1.x (alpha) |

---

## Top Priority Fixes

### P0 (Security - Fix Immediately)
1. **Remove `new Function()` from AgentNode.** Use `vm`/`isolated-vm` like CodeNode, or remove dynamic tool implementations entirely.
2. **Replace `Math.random()` UUID** with `crypto.randomUUID()`.

### P1 (Reliability - Fix Before Production)
3. **Fix DAG race condition.** Synchronize access to `execution.results`/`execution.variables` during parallel execution. Options: copy-on-write, mutex, or merge-after-completion pattern.
4. **Fix `resumeFromCheckpoint` status handling** to check for `completed_with_errors`.
5. **Add tests for WorkflowEngine, StorageManager, critical nodes** (HttpRequest, Conditional, CodeNode).

### P2 (Quality - Fix Before Public Launch)
6. **Move persistence implementations out of engine package** into adapter packages.
7. **Add ESLint configuration.**
8. **Reduce `any` usage** in public API -- add proper types for storage stats, audit trail, tenant context.
9. **Complete or remove stub features** (ParallelNode, WorkflowValidator placeholders, ObservabilityManager no-ops).

### P3 (DX - Fix for Adoption)
10. **Write documentation.** README, getting-started guide, API reference, examples.
11. **Simplify workflow schema** -- pick one format, deprecate V1.
12. **Add proper error messages** for missing adapter packages (e.g., "Install @f8synapse/adapter-redis to use Redis storage").

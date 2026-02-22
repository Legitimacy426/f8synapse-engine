---
phase: 04-a2a-agent-interoperability
plan: 01
subsystem: a2a
tags: [a2a-js-sdk, zod, vitest, tdd, iexecutionstore, task-store, agent-executor]

requires:
  - phase: 03-mcp-integration
    provides: nodes-mcp package scaffold pattern and IMcpClientManager type-erased interface pattern

provides:
  - "@f8synapse/nodes-a2a package scaffold with ESM+CJS+dts build"
  - "StorageManagerTaskStore: TaskStore adapter wrapping IExecutionStore for durable A2A task state"
  - "WorkflowAgentExecutor: AgentExecutor with Zod validation boundary (A2A-06 prompt injection guard)"
  - "IA2AClientManager interface on TenantContext.a2a (zero @a2a-js/sdk imports in engine)"

affects:
  - 04-02-a2a-server
  - 04-03-a2a-client
  - engine-TenantContext

tech-stack:
  added:
    - "@a2a-js/sdk@0.3.10 (nodes-a2a dependency)"
    - "express@4.21.2 (nodes-a2a dependency, used in later plans)"
    - "jose@6.1.3 (nodes-a2a dependency, used in later plans)"
    - "zod@4.3.5 (nodes-a2a dependency)"
  patterns:
    - "Type-erased interface pattern: IA2AClientManager uses Promise<unknown> to keep engine SDK-free (mirrors IMcpClientManager)"
    - "IExecutionStore adapter pattern: A2A tasks stored as PersistentWorkflowExecution with a2a_task__ prefix"
    - "try/finally pattern: eventBus.finished() always called to prevent SSE connection hangs"
    - "Zod validation boundary: taskInputSchema guards all inbound A2A messages before engine execution"

key-files:
  created:
    - "packages/nodes-a2a/package.json"
    - "packages/nodes-a2a/tsconfig.json"
    - "packages/nodes-a2a/tsdown.config.ts"
    - "packages/nodes-a2a/vitest.config.ts"
    - "packages/nodes-a2a/src/index.ts"
    - "packages/nodes-a2a/src/StorageManagerTaskStore.ts"
    - "packages/nodes-a2a/src/WorkflowAgentExecutor.ts"
    - "packages/nodes-a2a/src/__tests__/StorageManagerTaskStore.test.ts"
    - "packages/nodes-a2a/src/__tests__/WorkflowAgentExecutor.test.ts"
  modified:
    - "packages/engine/src/engine/types.ts (added IA2AClientManager interface and TenantContext.a2a field)"
    - "packages/engine/src/index.ts (export IA2AClientManager)"

key-decisions:
  - "IA2AClientManager.getClient() returns Promise<unknown> — engine stays @a2a-js/sdk-free; nodes-a2a satisfies with concrete type (mirrors Phase 03 IMcpClientManager decision)"
  - "StorageManagerTaskStore wraps IExecutionStore directly (not StorageManager) — direct interface injection maximizes testability with mock stores"
  - "a2a_task__ key prefix namespaces A2A tasks within IExecutionStore — avoids collision with workflow execution entries"
  - "WorkflowAgentExecutor uses minimal IWorkflowEngine structural interface — avoids importing WorkflowEngine class, keeps unit tests lightweight"
  - "taskInputSchema regex /^[a-zA-Z0-9_-]+$/ on workflowId — prevents path traversal and shell injection before any engine call (A2A-06)"
  - "cancelTask() uses try/finally — guarantees eventBus.finished() even if cancel logic throws"

patterns-established:
  - "StorageManagerTaskStore: PersistentWorkflowExecution as A2A task envelope with a2a_task__ prefix"
  - "WorkflowAgentExecutor: Zod parse -> engine call -> status publish pipeline with try/finally finished()"

requirements-completed:
  - A2A-04
  - A2A-06

duration: 3min
completed: 2026-02-22
---

# Phase 4 Plan 1: @f8synapse/nodes-a2a Foundation Summary

**StorageManagerTaskStore wrapping IExecutionStore for durable A2A task persistence and WorkflowAgentExecutor with Zod injection guard — 11 tests, zero @a2a-js/sdk in engine**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-02-22T03:55:24Z
- **Completed:** 2026-02-22T03:58:51Z
- **Tasks:** 2
- **Files modified:** 11

## Accomplishments

- Scaffolded `@f8synapse/nodes-a2a` workspace package (package.json, tsconfig, tsdown, vitest) mirroring nodes-mcp template
- Implemented `StorageManagerTaskStore`: TaskStore adapter that serializes A2A Task objects into `PersistentWorkflowExecution` entries with `a2a_task__` prefix — A2A task state survives server restarts when same IExecutionStore backend is used (A2A-04)
- Implemented `WorkflowAgentExecutor`: AgentExecutor with Zod validation boundary — the `taskInputSchema` regex rejects path traversal and injection attempts before any engine call (A2A-06)
- Added `IA2AClientManager` interface to `TenantContext.a2a` with zero `@a2a-js/sdk` imports in engine package — type-erased `Promise<unknown>` pattern mirrors Phase 03 IMcpClientManager decision

## Task Commits

1. **Task 1: Scaffold nodes-a2a, StorageManagerTaskStore, IA2AClientManager** - `48c4ad9` (feat)
2. **Task 2: WorkflowAgentExecutor with Zod validation boundary** - `2490582` (feat)

## Files Created/Modified

- `packages/nodes-a2a/package.json` - Package manifest with @a2a-js/sdk, express, jose, zod dependencies
- `packages/nodes-a2a/tsconfig.json` - TypeScript config (mirrors nodes-mcp)
- `packages/nodes-a2a/tsdown.config.ts` - Build config ESM+CJS+dts
- `packages/nodes-a2a/vitest.config.ts` - Test runner config
- `packages/nodes-a2a/src/index.ts` - Package entry: exports StorageManagerTaskStore, WorkflowAgentExecutor
- `packages/nodes-a2a/src/StorageManagerTaskStore.ts` - TaskStore adapter wrapping IExecutionStore
- `packages/nodes-a2a/src/WorkflowAgentExecutor.ts` - AgentExecutor with Zod validation guard
- `packages/nodes-a2a/src/__tests__/StorageManagerTaskStore.test.ts` - 4 unit tests (save/load, undefined, restart survival, overwrite)
- `packages/nodes-a2a/src/__tests__/WorkflowAgentExecutor.test.ts` - 7 unit tests (no text, invalid JSON, schema mismatch, injection, valid, engine throw, cancelTask)
- `packages/engine/src/engine/types.ts` - Added IA2AClientManager interface and TenantContext.a2a field
- `packages/engine/src/index.ts` - Exported IA2AClientManager

## Decisions Made

- **IA2AClientManager returns `Promise<unknown>`**: Engine package stays completely SDK-free. Mirrors IMcpClientManager pattern established in Phase 03.
- **StorageManagerTaskStore wraps IExecutionStore directly** (not StorageManager): Direct interface injection enables clean unit testing with in-memory Map mocks without needing the full StorageManager.
- **`a2a_task__` key prefix**: Namespaces A2A task entries within the same IExecutionStore to avoid collision with workflow execution records.
- **WorkflowAgentExecutor uses minimal structural interface `IWorkflowEngine`**: Avoids importing `WorkflowEngine` class in nodes-a2a, keeps unit tests independent of engine internals.
- **Zod regex `/^[a-zA-Z0-9_-]+$/` on workflowId**: Prompt injection guard — rejects `../../etc/passwd`, `workflow; rm -rf /`, and all non-identifier strings before engine invocation.
- **`try/finally` pattern in `execute()` and `cancelTask()`**: `eventBus.finished()` guaranteed on all code paths, preventing SSE connections from hanging indefinitely.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- **Pre-existing engine type-check failures**: `pnpm --filter @f8synapse/engine type-check` shows pre-existing errors (missing `@types/node` — affects `logger.ts`, `PathValidator.ts`, `security.ts`, `uuid.ts`). These are out-of-scope, existed before this plan, and are unrelated to IA2AClientManager changes. Our additions produced zero new type errors.

## User Setup Required

None - no external service configuration required. All dependencies installed via `pnpm install`.

## Next Phase Readiness

- `@f8synapse/nodes-a2a` package foundation is ready for A2A server implementation (04-02)
- `StorageManagerTaskStore` and `WorkflowAgentExecutor` are the two required adapters for `DefaultRequestHandler` in `@a2a-js/sdk`
- `IA2AClientManager` on `TenantContext.a2a` is ready for outbound A2A client pool (04-03)

---
*Phase: 04-a2a-agent-interoperability*
*Completed: 2026-02-22*

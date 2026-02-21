---
phase: 01-security-hardening-reliability
plan: 04
subsystem: api
tags: [typescript, workflow-schema, persistence, ioredis, sqlite3, migration, peer-dependencies]

# Dependency graph
requires:
  - phase: 01-02
    provides: WorkflowEngine refactors, persistence layer, StorageManager

provides:
  - V2-only workflow schema (WorkflowDefinitionV1 removed entirely)
  - V1MigrationError with human-readable diff and RFC 6902 JSON Patch output
  - throwIfV1() / detectV1Workflow() guard utilities
  - Public API any types replaced (TenantContext.metadata.properties, getExecutionAuditTrail, getStorageStats)
  - ioredis as optional peer dependency in nodes-core (not hard dependency)
  - Redis and SQLite stores lazy-loaded in StorageManager — engine import no longer requires ioredis/sqlite3

affects:
  - 01-05
  - Phase 2 (MCP ecosystem)
  - Any consumer importing WorkflowDefinitionV1 (breaking: type removed)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - V1 workflow detection via structural inspection (nodes Array vs Record, start field presence)
    - V1 migration errors with machine-readable JSON Patch for tooling consumption
    - Optional peer dependency pattern for heavy native/network dependencies (ioredis, sqlite3)
    - Dynamic import() for lazy-loading optional stores to avoid eager resolution of peer deps

key-files:
  created:
    - packages/engine/src/utils/v1-migration.ts
  modified:
    - packages/engine/src/types/workflow-schema.ts
    - packages/engine/src/engine/WorkflowEngine.ts
    - packages/engine/src/engine/types.ts
    - packages/engine/src/index.ts
    - packages/engine/src/persistence/StorageManager.ts
    - packages/nodes-core/package.json

key-decisions:
  - "WorkflowDefinitionV1 type removed entirely — clean break with no backward compatibility shim"
  - "convexDeps.client/api remain typed as any with explanatory comments — Convex types unavailable without convex package"
  - "FileExecutionStore remains as direct import (Node.js built-ins only) — no peer dep needed"
  - "StorageManager.createStore() made async to support dynamic import for Redis/SQLite lazy loading"

patterns-established:
  - "Lazy-loading pattern: dynamic import() inside switch cases for optional adapter stores"
  - "Peer dep guard: actionable install error message when optional dep missing"
  - "Migration error pattern: V1MigrationError provides humanReadable + jsonPatch + migrationGuide fields"

requirements-completed: [SCH-01, SCH-02, SCH-03, SCH-04, SCH-05]

# Metrics
duration: 3min
completed: 2026-02-21
---

# Phase 01 Plan 04: V1 Schema Removal + Persistence Architecture Summary

**V2-only workflow schema with V1MigrationError (diff + JSON Patch), typed public API, and lazy-loaded optional persistence stores that decouple ioredis/sqlite3 from core engine import**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-02-21T02:52:16Z
- **Completed:** 2026-02-21T02:55:28Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- Removed `WorkflowDefinitionV1` interface and union type — V2 is the only accepted schema
- Created `v1-migration.ts` with `detectV1Workflow()`, `throwIfV1()`, and `V1MigrationError` class
- `V1MigrationError` provides human-readable diff output and RFC 6902 JSON Patch array for tooling consumption
- Replaced `any` return types on `getExecutionAuditTrail()` and `getStorageStats()` with concrete types
- Fixed `TenantContext.metadata.properties` from `Record<string, any>` to `Record<string, unknown>`
- Moved `ioredis` from `dependencies` to `peerDependencies` (optional) in `nodes-core`
- `StorageManager` now lazy-loads Redis and SQLite stores via `dynamic import()` — engine import no longer triggers ioredis/sqlite3 resolution

## Task Commits

Each task was committed atomically:

1. **Task 1: Remove V1 schema, add migration utility, fix public API any types** - `df79e3d` (feat)
2. **Task 2: Fix peer dependencies and extract persistence adapters** - `7ea6680` (feat)

**Plan metadata:** (docs commit to follow)

## Files Created/Modified
- `packages/engine/src/utils/v1-migration.ts` - New: V1 detection, V1MigrationError, throwIfV1 guard
- `packages/engine/src/types/workflow-schema.ts` - Removed WorkflowDefinitionV1 and V1 union type; removed `any` types
- `packages/engine/src/engine/WorkflowEngine.ts` - Removed V1 conversion, added throwIfV1 guard, fixed any return types
- `packages/engine/src/engine/types.ts` - TenantContext.metadata.properties: Record<string,unknown>; convexDeps comments
- `packages/engine/src/index.ts` - Export V1 migration utilities; removed WorkflowDefinitionV1 export
- `packages/engine/src/persistence/StorageManager.ts` - Async createStore(), dynamic import for Redis/SQLite
- `packages/nodes-core/package.json` - ioredis moved to peerDependencies with optional: true

## Decisions Made
- `WorkflowDefinitionV1` type removed entirely — no backward compatibility shim. Pre-1.0 clean break is acceptable (decision recorded at project init).
- `convexDeps.client/api` remain typed as `any` with explanatory comments — the Convex client type requires the `convex` package which cannot be added as a dependency here without creating a hard coupling.
- `FileExecutionStore` remains as a direct import since it uses only Node.js built-ins (`fs`, `path`) — no peer dependency issue.
- `StorageManager.createStore()` made `async` to enable `await import()` for optional stores. This is the minimal change needed without restructuring the factory further.

## Deviations from Plan

None — plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness
- Plan 05 (final plan in Phase 1) is unblocked and can proceed
- Breaking change: any consumer importing `WorkflowDefinitionV1` will receive a TypeScript error — migration utility exports are available from `@f8synapse/engine`
- ioredis users of `@f8synapse/nodes-core` must now have ioredis in their own `package.json` (it's no longer hoisted from nodes-core's dependencies)

---
*Phase: 01-security-hardening-reliability*
*Completed: 2026-02-21*

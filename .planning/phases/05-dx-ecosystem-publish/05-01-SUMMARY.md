---
phase: 05-dx-ecosystem-publish
plan: 01
subsystem: engine
tags: [concurrency, rate-limiting, semaphore, multi-tenant, reliability]

# Dependency graph
requires:
  - phase: 01-security-hardening-reliability
    provides: TenantContext.rateLimits field (aiRequestsPerMinute, maxConcurrentExecutions) already defined but unenforced

provides:
  - Semaphore class with permit-queue for bounded concurrency
  - ConcurrencyManager per-tenant semaphore registry
  - RateLimitManager sliding-window fixed-counter rate limiter
  - WorkflowEngine.executeWorkflow gated by ConcurrencyManager when maxConcurrentExecutions is set
  - WorkflowEngine.getRateLimitManager() getter for AI node rate-check access
  - ConcurrencyManager, RateLimitManager, Semaphore exported from @f8synapse/engine

affects:
  - Phase 05 AI observability plans (rate limit access for AI nodes)
  - Any nodes-core AI nodes that call provider APIs (aiRequestsPerMinute check)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Semaphore permit-queue pattern (FIFO resolve on release)
    - Per-tenant resource registry (lazy-init Map keyed by tenantId)
    - Sliding-window fixed-counter (Date.now() windowStart, reset on expiry)
    - Transparent concurrency gate (gatedRunExecution wraps runExecution without changing executeWorkflow signature)

key-files:
  created:
    - packages/engine/src/engine/ConcurrencyManager.ts
    - packages/engine/src/engine/RateLimitManager.ts
    - packages/engine/src/__tests__/concurrency-manager.test.ts
    - packages/engine/src/__tests__/rate-limit-manager.test.ts
  modified:
    - packages/engine/src/engine/WorkflowEngine.ts
    - packages/engine/src/index.ts

key-decisions:
  - "ConcurrencyManager is per-WorkflowEngine-instance (per-tenant): semaphores are created once for the engine lifetime, not per-call"
  - "getRateLimitManager() getter exposes RateLimitManager to AI nodes without changing TenantContext interface — nodes receive it via engine reference on TenantContext"
  - "gatedRunExecution wraps runExecution transparently: executeWorkflow signature unchanged, no regression to fire-and-forget callers"
  - "Semaphore queue is FIFO (shift not pop) to prevent starvation under sustained load"

patterns-established:
  - "Transparent gate pattern: wrap inner async function, leave outer signature unchanged"
  - "Lazy-init registry: Map.has() check then Map.set() on first access"

requirements-completed: [REL-04, REL-05]

# Metrics
duration: 3min
completed: 2026-02-22
---

# Phase 05 Plan 01: ConcurrencyManager and RateLimitManager Summary

**Semaphore-based per-tenant concurrency gate (REL-04) and sliding-window AI rate limiter (REL-05) wired into WorkflowEngine.executeWorkflow() with zero signature changes**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-02-22T04:43:07Z
- **Completed:** 2026-02-22T04:46:00Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments
- Implemented Semaphore with permit queuing (FIFO) — third acquirer blocks until release when permits=2
- ConcurrencyManager lazily creates one Semaphore per tenantId, returns same instance on repeat calls
- RateLimitManager sliding-window fixed-counter resets after 60 s, independent per tenantId
- WorkflowEngine.executeWorkflow now gates on maxConcurrentExecutions transparently via gatedRunExecution wrapper
- getRateLimitManager() getter exposes limiter for AI node rate checks (aiRequestsPerMinute)
- Semaphore, ConcurrencyManager, RateLimitManager exported from @f8synapse/engine public API

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement ConcurrencyManager and RateLimitManager with TDD** - `b5168ba` (feat)
2. **Task 2: Wire ConcurrencyManager and RateLimitManager into WorkflowEngine** - `0cace12` (feat)

_Note: TDD tasks — RED (failing tests) and GREEN (implementation) committed together in single task commit_

## Files Created/Modified
- `packages/engine/src/engine/ConcurrencyManager.ts` - Semaphore + ConcurrencyManager per-tenant registry
- `packages/engine/src/engine/RateLimitManager.ts` - Sliding-window rate limiter keyed by tenantId
- `packages/engine/src/__tests__/concurrency-manager.test.ts` - 5 tests: semaphore blocking, queuing, tenant isolation
- `packages/engine/src/__tests__/rate-limit-manager.test.ts` - 4 tests: allow/deny, window reset, tenant isolation
- `packages/engine/src/engine/WorkflowEngine.ts` - ConcurrencyManager/RateLimitManager fields, gate wiring, getter
- `packages/engine/src/index.ts` - Added exports for Semaphore, ConcurrencyManager, RateLimitManager

## Decisions Made
- ConcurrencyManager is per-WorkflowEngine-instance: semaphores survive for the engine lifetime, not recreated per call
- getRateLimitManager() getter exposes RateLimitManager to AI nodes without changing TenantContext interface
- gatedRunExecution wraps runExecution transparently: executeWorkflow signature unchanged
- Semaphore queue uses shift() not pop() for FIFO to prevent starvation under sustained load

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- REL-04 (per-tenant concurrency limits) and REL-05 (AI request rate limiting) are now enforced
- RateLimitManager accessible via engine.getRateLimitManager() for AI node integration in subsequent plans
- All 189 existing tests pass, 16 test files, zero regression

---
*Phase: 05-dx-ecosystem-publish*
*Completed: 2026-02-22*

## Self-Check: PASSED

- FOUND: packages/engine/src/engine/ConcurrencyManager.ts
- FOUND: packages/engine/src/engine/RateLimitManager.ts
- FOUND: packages/engine/src/__tests__/concurrency-manager.test.ts
- FOUND: packages/engine/src/__tests__/rate-limit-manager.test.ts
- FOUND: .planning/phases/05-dx-ecosystem-publish/05-01-SUMMARY.md
- FOUND commit b5168ba: feat(05-01): implement ConcurrencyManager and RateLimitManager with TDD
- FOUND commit 0cace12: feat(05-01): wire ConcurrencyManager and RateLimitManager into WorkflowEngine

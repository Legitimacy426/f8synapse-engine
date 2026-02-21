---
phase: 02-test-coverage-documentation
plan: 01
subsystem: testing
tags: [vitest, coverage, v8, isolated-vm, security, sandbox, tenant-isolation, dag, parallel, checkpoint-resume]

# Dependency graph
requires:
  - phase: 01-security-hardening-reliability
    provides: AgentNode sandbox (SEC-01), tenant secret isolation (SEC-05/01-03), DAG parallel execution (REL-03/01-02), checkpoint/resume status handling
provides:
  - Vitest v4 installed with coverage.include config (no coverage.all)
  - AgentNode isolated-vm sandbox regression tests (graceful skip when native binary absent)
  - EnvSecretsAdapter and InMemorySecretsAdapter tenant isolation regression tests
  - 50-branch DAG parallel execution stress test with selective variable merge verification
  - Checkpoint persistence and status preservation regression tests
affects: [02-02, 02-03, 02-04, 02-05]

# Tech tracking
tech-stack:
  added: [vitest@^4, @vitest/coverage-v8@^4]
  patterns:
    - describe.skipIf for conditional test execution based on runtime environment
    - Direct ExecutionOrchestrator tests for DAG behavior (no full engine setup)
    - MemoryExecutionStore injected via factory config.store for integration testing

key-files:
  created:
    - packages/engine/src/__tests__/security/AgentNode.isolation.test.ts
    - packages/engine/src/__tests__/security/TenantSecrets.test.ts
    - packages/engine/src/__tests__/security/DAGStress.test.ts
    - packages/engine/src/__tests__/CheckpointResume.test.ts
  modified:
    - packages/engine/package.json
    - packages/engine/vitest.config.ts
    - pnpm-lock.yaml

key-decisions:
  - "Vitest v4 coverage config uses coverage.include (not coverage.all which was removed in v4)"
  - "AgentNode sandbox tests use describe.skipIf when isolated-vm native binary is not compiled — sandbox isolation is real, not mocked"
  - "DAGStress tests target ExecutionOrchestrator.executeWorkflow directly (50 independent nodes, no ParallelNode dependency from nodes-core)"
  - "CheckpointResume tests use createWorkflowEngine factory with config.store to inject MemoryExecutionStore"

patterns-established:
  - "Pattern 1: Security test files live in src/__tests__/security/ subdirectory"
  - "Pattern 2: Native binary tests use describe.skipIf(!hasNativeDep) with async availability check"
  - "Pattern 3: DAG stress tests create N independent nodes (no 'next' links) to trigger parallel executeDAG path"

requirements-completed:
  - OBS-04

# Metrics
duration: 4min
completed: 2026-02-21
---

# Phase 02 Plan 01: Vitest v4 Upgrade and Security Regression Tests Summary

**Vitest v4 with coverage.include config plus 15 new security regression tests covering sandbox isolation, tenant secret isolation, 50-branch DAG stress, and checkpoint/resume status handling**

## Performance

- **Duration:** 4 min
- **Started:** 2026-02-21T03:54:05Z
- **Completed:** 2026-02-21T03:58:00Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments

- Upgraded vitest from ^3 to ^4 and @vitest/coverage-v8 from ^3 to ^4 with no test regressions
- Added `coverage.include`, `coverage.exclude`, and `coverage.reporter` to vitest.config.ts (removed coverage.all which was removed in v4)
- Created 4 new test files with 15+ test cases covering Phase 1 security regressions
- All 120 tests pass, 6 sandbox tests gracefully skipped (isolated-vm not compiled in this environment)
- Coverage report runs successfully with the new v4 config

## Task Commits

Each task was committed atomically:

1. **Task 1: Upgrade Vitest to v4 and update config** - `ea5a538` (chore)
2. **Task 2: Write security regression tests and checkpoint/resume tests** - `11a565a` (feat)

## Files Created/Modified

- `packages/engine/package.json` - Upgraded vitest@^4 and @vitest/coverage-v8@^4
- `packages/engine/vitest.config.ts` - Added coverage.include/exclude/reporter config
- `pnpm-lock.yaml` - Updated lockfile for v4 packages
- `packages/engine/src/__tests__/security/AgentNode.isolation.test.ts` - 7 tests (1 pass + 6 skipped) for isolated-vm sandbox violations, timeout, and safe computation
- `packages/engine/src/__tests__/security/TenantSecrets.test.ts` - 8 tests for EnvSecretsAdapter and InMemorySecretsAdapter tenant isolation
- `packages/engine/src/__tests__/security/DAGStress.test.ts` - 3 tests for 50-branch DAG execution with state isolation verification
- `packages/engine/src/__tests__/CheckpointResume.test.ts` - 4 tests for checkpoint persistence and non-existent checkpoint error handling

## Decisions Made

- Vitest v4 `coverage.include` is the correct replacement for the removed `coverage.all` option — `coverage.all` was eliminated in v4 since `include` achieves the same scoping effect
- AgentNode sandbox tests use `describe.skipIf(!hasIsolatedVm)` with an async availability check — tests are real (not mocked) but skip gracefully when the native binary is not compiled
- DAGStress tests target `ExecutionOrchestrator.executeWorkflow` directly using 50 independent nodes (no `next` relationships) — this triggers the DAG code path without requiring `ParallelNode` from `packages/nodes-core`
- CheckpointResume tests use `createWorkflowEngine(tenantCtx, { store })` to inject a `MemoryExecutionStore` directly, bypassing `StorageManager`'s factory logic

## Deviations from Plan

None - plan executed exactly as written. The plan explicitly specified the `describe.skipIf` pattern for sandbox tests, which was followed precisely.

**Note:** During Task 1 verification, it was observed that 10 pre-existing WorkflowValidator test failures (present before this plan) were actually already fixed by a later TDD commit (`4139a43`) already in the repo history. This was a discovery, not a deviation.

## Issues Encountered

None significant. The isolated-vm native binary is not compiled in this environment, which is expected and handled gracefully via `describe.skipIf`.

## Next Phase Readiness

- Vitest v4 is configured and ready for plan 02-03 (which adds coverage thresholds once enough tests exist)
- Security regression tests provide regression protection for all Phase 1 security fixes
- Coverage report infrastructure is in place for plan 02-02 (additional test coverage)

---
*Phase: 02-test-coverage-documentation*
*Completed: 2026-02-21*

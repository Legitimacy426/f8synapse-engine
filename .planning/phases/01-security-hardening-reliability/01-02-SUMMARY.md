---
phase: 01-security-hardening-reliability
plan: "02"
subsystem: engine
tags: [parallel-execution, dag, structuredClone, checkpoint-resume, workflow-engine]

# Dependency graph
requires: []
provides:
  - "Immutable snapshot pattern for DAG parallel branch execution via structuredClone"
  - "Real ParallelNode with all/race modes, merge/array merge strategies, and validate()"
  - "Status-aware resumeFromCheckpoint: completed, completed_with_errors, failed"
affects: [all-phases, engine-consumers]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "structuredClone per parallel branch before Promise.all — prevents shared mutable state"
    - "Selective result merge: only nodeId result and nodeId_result variable merge back to main execution"
    - "Conditional status determination in checkpoint resume — check nodeErrors and failed results before setting status"

key-files:
  created: []
  modified:
    - packages/engine/src/engine/ExecutionOrchestrator.ts
    - packages/nodes-core/src/nodes/logic/ParallelNode.ts
    - packages/engine/src/engine/WorkflowEngine.ts

key-decisions:
  - "Selective variable merge after parallel branches: copy only nodeId_result per branch, not last_result, to avoid race condition where last-writer-wins"
  - "ParallelNode returns metadata.parallel=true signal for orchestrator detection — no interface changes needed"
  - "WorkflowExecution['status'] already included completed_with_errors — no type changes required"

patterns-established:
  - "Branch isolation pattern: structuredClone before concurrent work, selective merge after Promise.all"
  - "Signal-based parallel coordination: node returns metadata.parallel=true, orchestrator detects and spawns branches"

requirements-completed: [REL-01, REL-02, REL-03]

# Metrics
duration: 8min
completed: 2026-02-21
---

# Phase 1 Plan 02: Reliability Bugs Summary

**DAG parallel branch isolation via structuredClone, real ParallelNode with all/race modes, and status-aware checkpoint resume that preserves completed_with_errors**

## Performance

- **Duration:** 8 min
- **Started:** 2026-02-21T02:41:36Z
- **Completed:** 2026-02-21T02:49:30Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- DAG parallel branches now receive isolated structuredClone of execution state — eliminates race condition where concurrent branches mutated shared results/variables
- Selective result merge after Promise.all: only the specific nodeId's result and nodeId_result variable are merged back into main execution, preventing cross-branch contamination
- ParallelNode replaced with real implementation supporting all/race modes, merge/array merge strategies, validate() enforcement of >=2 branches, and mergeBranchResults() helper
- resumeFromCheckpoint now conditionally determines final status: preserves 'failed' if orchestrator set it, sets 'completed_with_errors' when nodeErrors exist or failed results found, sets 'completed' only for clean runs

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement immutable snapshot pattern and real ParallelNode** - `619e8dd` (feat)
2. **Task 2: Fix resumeFromCheckpoint status handling** - `ffef334` (fix)

**Plan metadata:** (docs commit — see below)

## Files Created/Modified
- `packages/engine/src/engine/ExecutionOrchestrator.ts` - DAG loop now creates structuredClone per branch, selective merge of results after Promise.all, propagates branch nodeErrors to main execution
- `packages/nodes-core/src/nodes/logic/ParallelNode.ts` - Full real implementation replacing stub: ParallelNodeConfig with required branches/mode/mergeStrategy, validate(), execute() returning parallel metadata, mergeBranchResults() method
- `packages/engine/src/engine/WorkflowEngine.ts` - resumeFromCheckpoint status determination is now conditional: checks nodeErrors, failed results, and orchestrator-set 'failed' before assigning final status

## Decisions Made
- **Selective variable merge:** Only `nodeId_result` (scoped per-node) is merged back from each branch snapshot. `last_result` is deliberately excluded to avoid a race condition where whichever branch finishes last would silently overwrite previous branch outputs.
- **Signal-based parallel coordination:** ParallelNode returns `metadata.parallel=true` to signal the orchestrator. No BaseNode interface changes required — metadata field already existed in NodeResult.
- **No type file changes needed:** `WorkflowExecution['status']` union in `node.ts` already included `'completed_with_errors'` — the bug was purely in WorkflowEngine's unconditional assignment.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Installed missing node_modules before build**
- **Found during:** Task 1 verification (build step)
- **Issue:** `node_modules` was missing — pnpm install had not been run, `tsdown: command not found`
- **Fix:** Ran `pnpm install` at monorepo root
- **Files modified:** None (no package.json changes — all dependencies already declared)
- **Verification:** Both `pnpm --filter @f8synapse/engine build` and `pnpm --filter @f8synapse/nodes-core build` succeeded
- **Committed in:** Not committed (ephemeral environment setup, not a code change)

---

**Total deviations:** 1 auto-fixed (1 blocking — missing node_modules)
**Impact on plan:** Required to verify builds. No code scope creep.

## Issues Encountered
- Missing node_modules required `pnpm install` before builds could run — resolved immediately via Rule 3

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- REL-01, REL-02, REL-03 requirements complete
- DAG parallel execution is now safe for concurrent workflows
- Checkpoint resume correctly reports error status — observability consumers (eventBus, storage) receive accurate final status
- Remaining Phase 1 plans (01-03 through 01-05) can proceed — no blockers from this plan

## Self-Check: PASSED

- FOUND: 01-02-SUMMARY.md
- FOUND: ExecutionOrchestrator.ts
- FOUND: ParallelNode.ts
- FOUND: WorkflowEngine.ts
- FOUND commit 619e8dd: feat(01-02): implement immutable snapshot pattern and real ParallelNode
- FOUND commit ffef334: fix(01-02): status-aware checkpoint resume in WorkflowEngine

---
*Phase: 01-security-hardening-reliability*
*Completed: 2026-02-21*

---
phase: 05-dx-ecosystem-publish
plan: 05
subsystem: workflow-execution
tags: [human-in-the-loop, approval, checkpoint-resume, audit-trail, event-bus, persistence]

requires:
  - phase: 04-a2a-agent-interoperability
    provides: TenantContext interface pattern for optional adapter fields

provides:
  - WaitForApprovalNode: suspends execution with approval token + waiting:true signal
  - ExecutionOrchestrator pause gate: detects waiting:true, sets status='paused', halts traversal
  - TenantContext.store: IExecutionStore field for durable node-level audit trail access
  - AuditEntry.eventType extended with 'approval_requested'
  - MemoryExecutionStore: confirmed production-ready with all 16 IExecutionStore methods
  - ConvexExecutionStore: full integration requirements documented (PER-02)

affects:
  - phase-05-remaining-plans
  - consumers building human-in-the-loop workflows

tech-stack:
  added: []
  patterns:
    - WaitForApprovalNode uses tenantContext.store.addAuditEntry (IExecutionStore) for token mapping — not tenantContext.storage (IStorageAdapter)
    - Pause-on-waiting pattern: nodes return { waiting:true } to signal ExecutionOrchestrator to pause
    - TenantContext optional adapter fields follow the same IA2AClientManager/IMcpClientManager pattern

key-files:
  created:
    - packages/nodes-core/src/nodes/workflow/WaitForApprovalNode.ts
    - packages/nodes-core/src/__tests__/wait-for-approval.test.ts
  modified:
    - packages/engine/src/engine/types.ts
    - packages/engine/src/engine/ExecutionOrchestrator.ts
    - packages/engine/src/types/persistence.ts
    - packages/nodes-core/src/index.ts
    - packages/adapter-memory/src/MemoryExecutionStore.ts
    - packages/adapter-convex/src/ConvexExecutionStore.ts

key-decisions:
  - "WaitForApprovalNode uses tenantContext.store (IExecutionStore) for audit entry, NOT tenantContext.storage (IStorageAdapter which is file-ops only)"
  - "AuditEntry.eventType union extended with 'approval_requested' to accommodate human-in-the-loop audit events"
  - "ExecutionOrchestrator pause gate placed AFTER afterNode hook but BEFORE updateExecutionVariables+determineNextNode to ensure result data is captured before halting"
  - "MemoryExecutionStore confirmed production-ready — all 16 IExecutionStore methods implemented with zero stubs"
  - "ConvexExecutionStore documented with full integration requirements (PER-02) — no code changes needed, only documentation"

patterns-established:
  - "Pause pattern: nodes signal pause by returning result.data.waiting === true; orchestrator detects and halts"
  - "Token-to-execution mapping: stored durably via tenantContext.store.addAuditEntry with eventType 'approval_requested'"
  - "Resume flow: existing engine.executeWorkflow with resumeFromCheckpoint option (no new resume API needed)"

requirements-completed: [TRG-03, TRG-04, PER-02, PER-03]

duration: 8min
completed: 2026-02-22
---

# Phase 05 Plan 05: WaitForApprovalNode + Orchestrator Pause Gate Summary

**WaitForApprovalNode suspends execution with a UUID approval token, stored via tenantContext.store.addAuditEntry; ExecutionOrchestrator detects waiting:true to pause without further node traversal**

## Performance

- **Duration:** ~8 min
- **Started:** 2026-02-22T04:43:38Z
- **Completed:** 2026-02-22T04:51:00Z
- **Tasks:** 2
- **Files modified:** 8

## Accomplishments

- WaitForApprovalNode implemented: generates UUID token, returns `{ success:true, data:{ approvalToken, waiting:true, prompt } }`, stores token via `tenantContext.store.addAuditEntry` (IExecutionStore), publishes `approval.requested` event via `tenantContext.eventBus`
- ExecutionOrchestrator pause gate: detects `result.data?.waiting === true` after the afterNode hook, updates variables, sets `execution.status = 'paused'`, returns without calling `determineNextNode`
- TenantContext.store optional field added — follows existing pattern (IMcpClientManager, IA2AClientManager)
- AuditEntry.eventType union extended with `'approval_requested'`
- 9 tests all passing for WaitForApprovalNode (type, token UUID, prompt passthrough, addAuditEntry call, eventBus.publish call, no-context safety, validate())
- Memory adapter audit (PER-03): confirmed all 16 IExecutionStore methods fully implemented, zero 'not implemented' stubs; added production-ready documentation comment
- Convex adapter audit (PER-02): documented all integration requirements (Convex schema, API reference, ConvexHttpClient) — no code stubs, all 16 methods present

## Task Commits

1. **Task 1: WaitForApprovalNode + TenantContext.store + Orchestrator pause gate** - `7986051` (feat)
2. **Task 2: Adapter audit for production readiness** - `058b3ec` (chore)

**Plan metadata:** (pending final commit)

## Files Created/Modified

- `packages/nodes-core/src/nodes/workflow/WaitForApprovalNode.ts` - Human-in-the-loop pause node; type='wait_for_approval'
- `packages/nodes-core/src/__tests__/wait-for-approval.test.ts` - 9 tests for WaitForApprovalNode
- `packages/engine/src/engine/types.ts` - Added store?: IExecutionStore to TenantContext
- `packages/engine/src/engine/ExecutionOrchestrator.ts` - Added waiting:true detection gate in executeNode
- `packages/engine/src/types/persistence.ts` - Extended AuditEntry.eventType with 'approval_requested'
- `packages/nodes-core/src/index.ts` - Registered wait_for_approval and exported WaitForApprovalNode/WaitForApprovalConfig
- `packages/adapter-memory/src/MemoryExecutionStore.ts` - Added production-ready documentation comment block
- `packages/adapter-convex/src/ConvexExecutionStore.ts` - Added integration requirements documentation (PER-02)

## Decisions Made

- **IExecutionStore vs IStorageAdapter for token storage:** WaitForApprovalNode uses `tenantContext.store` (IExecutionStore with addAuditEntry) not `tenantContext.storage` (IStorageAdapter which is file read/write only). This is correct — audit entries are execution events, not file operations.
- **AuditEntry.eventType extension:** Added `'approval_requested'` to the union literal type rather than using a generic string — maintains type safety while supporting the new event category.
- **Pause gate position:** Gate is placed AFTER `afterNode` hook (checkpoint creation fires first) and BEFORE `updateExecutionVariables + determineNextNode` — but variables ARE updated in the gate before returning, so the approval token is accessible in subsequent resume.
- **Memory adapter audit result:** All 16 methods implemented — no changes needed beyond adding documentation comment.
- **Convex adapter audit result:** All 16 methods present and internally complete — documentation added to clarify which Convex functions must exist in the consuming app's schema.

## Deviations from Plan

None — plan executed exactly as written. The existing codebase was in better shape than anticipated:
- `'paused'` was already in the WorkflowExecution.status union (no `as any` cast needed)
- MemoryExecutionStore already had all 16 methods fully implemented
- ConvexExecutionStore already had all 16 methods present

## Issues Encountered

None.

## Next Phase Readiness

- WaitForApprovalNode registered as `wait_for_approval` and exported from `@f8synapse/nodes-core`
- Resume flow uses the existing `engine.executeWorkflow` with `resumeFromCheckpoint` option (no new API needed)
- All adapters confirmed production-ready for Phase 05 remaining plans

---
*Phase: 05-dx-ecosystem-publish*
*Completed: 2026-02-22*

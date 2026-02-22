---
milestone: v1.0
audited: 2026-02-22T05:15:00Z
status: gaps_found
scores:
  requirements: 46/50
  phases: 5/5
  integration: 34/38
  flows: 6/9
gaps:
  requirements:
    - id: "REL-05"
      status: "unsatisfied"
      phase: "Phase 5"
      claimed_by_plans: ["05-01-PLAN.md"]
      completed_by_plans: ["05-01-SUMMARY.md"]
      verification_status: "passed"
      evidence: "RateLimitManager instantiated and exported via WorkflowEngine.getRateLimitManager(), but no AI node (LlmNode, AgentNode, AiCompletionNode) calls checkLimit(). TenantContext.rateLimits.aiRequestsPerMinute has no enforcement path."
    - id: "OBS-01"
      status: "partial"
      phase: "Phase 1"
      claimed_by_plans: ["01-05-PLAN.md"]
      completed_by_plans: ["01-05-SUMMARY.md"]
      verification_status: "passed"
      evidence: "Node-level hooks (recordNodeStart/recordNodeComplete) are wired via factory.ts. However, ObservabilityManager.onWorkflowStarted/onWorkflowCompleted are never called from WorkflowEngine — no workflow-level OTel root spans are created."
    - id: "OBS-02"
      status: "partial"
      phase: "Phase 5"
      claimed_by_plans: ["05-02-PLAN.md"]
      completed_by_plans: ["05-02-SUMMARY.md"]
      verification_status: "passed"
      evidence: "TracingManager uses real OTel API and initializeOtlpTracing() works. But TracingManager.startWorkflowTrace() is only called from ObservabilityManager.onWorkflowStarted() which is itself never called — workflow root spans never appear in OTLP backends."
    - id: "TRG-04"
      status: "partial"
      phase: "Phase 5"
      claimed_by_plans: ["05-05-PLAN.md"]
      completed_by_plans: ["05-05-SUMMARY.md"]
      verification_status: "passed"
      evidence: "WaitForApprovalNode correctly uses tenantContext.store.addAuditEntry() but factory.ts never assigns tenantContext.store. Guard silently skips persistence. Approval token returned in result but not durably stored."
  integration:
    - from: "Phase 4 (WorkflowAgentExecutor)"
      to: "Phase 1 (WorkflowEngine + V1 migration)"
      issue: "WorkflowAgentExecutor passes { id: workflowId } to engine.executeWorkflow() — detectV1Workflow() triggers V1MigrationError because the object has no version/start/nodes. All inbound A2A tasks fail. Needs workflow lookup by ID."
      affected_requirements: ["A2A-02", "A2A-03"]
    - from: "Phase 5 (factory.ts)"
      to: "Phase 1 (ObservabilityManager)"
      issue: "factory.ts receives observabilityManager but only wires node-level hooks. onWorkflowStarted/onWorkflowCompleted never called — no workflow root OTel spans."
      affected_requirements: ["OBS-01", "OBS-02"]
    - from: "Phase 5 (factory.ts)"
      to: "Phase 5 (WaitForApprovalNode)"
      issue: "factory.ts never assigns tenantContext.store from StorageManager. WaitForApprovalNode silently skips token persistence."
      affected_requirements: ["TRG-04", "PER-02"]
    - from: "Phase 5 (RateLimitManager)"
      to: "Phase 1 (AI nodes in nodes-ai)"
      issue: "RateLimitManager exposed via getter but no AI node calls checkLimit(). Rate limiting configured but never enforced."
      affected_requirements: ["REL-05"]
  flows:
    - name: "A2A inbound task → workflow execution"
      breaks_at: "WorkflowAgentExecutor.execute() line 55-58 — passes { id: workflowId } instead of WorkflowDefinitionV2"
      severity: "HIGH"
    - name: "AI workflow → OTel tracing"
      breaks_at: "factory.ts — onWorkflowStarted() never called, no workflow root span"
      severity: "MEDIUM"
    - name: "WaitForApproval → pause → resume"
      breaks_at: "factory.ts — tenantContext.store never populated, token not durably stored"
      severity: "MEDIUM"
tech_debt:
  - phase: 01-security-hardening-reliability
    items:
      - "RateLimiter class in security.ts uses `any` for convexClient/api params (pre-existing)"
      - "eslint.config.mjs: no-empty, prefer-const rules set to warn not error (intentional)"
  - phase: 02-test-coverage-documentation
    items:
      - "README.md: TODO comment for npm badges (deferred until first publish)"
  - phase: 05-dx-ecosystem-publish
    items:
      - "FallbackAwareProvider exported and documented but not auto-wired in factory.ts — developer must construct manually"
      - "Unprotected HTTP routes (A2A, webhook, MCP) — by design, auth is application-layer concern"
---

# Milestone v1.0 Audit Report

**Audited:** 2026-02-22
**Status:** GAPS FOUND
**Requirements:** 46/50 satisfied (4 with integration gaps)
**Phases:** 5/5 verified (all phase-level verifications passed)
**Integration:** 34/38 cross-phase connections wired
**E2E Flows:** 6/9 complete

---

## Phase Verification Summary

| Phase | Status | Score | Requirements |
|-------|--------|-------|--------------|
| 1. Security Hardening + Reliability | PASSED | 17/17 | 15/15 satisfied |
| 2. Test Coverage + Documentation | PASSED | 14/14 | 10/10 satisfied |
| 3. MCP Integration | PASSED | 11/11 | 6/6 satisfied |
| 4. A2A Agent Interoperability | PASSED | 13/13 | 6/6 satisfied |
| 5. DX, Ecosystem + Publish | PASSED | 13/13 | 13/13 satisfied |

All phases pass their individual verifications. The gaps below are **cross-phase integration issues** — each component works in isolation but some wiring between phases is missing.

---

## 3-Source Requirements Cross-Reference

### Source Legend
- **V** = Phase VERIFICATION.md status
- **S** = SUMMARY.md `requirements-completed` frontmatter
- **T** = REQUIREMENTS.md traceability table checkbox

### Full Matrix (50 Requirements)

| REQ-ID | Phase | V | S | T | Final Status |
|--------|-------|---|---|---|--------------|
| SEC-01 | 1 | SATISFIED | 01-01 | [ ] | **satisfied** |
| SEC-02 | 1 | SATISFIED | 01-01 | [ ] | **satisfied** |
| SEC-03 | 1 | SATISFIED | 01-03 | [ ] | **satisfied** |
| SEC-04 | 1 | SATISFIED | 01-03 | [ ] | **satisfied** |
| SEC-05 | 1 | SATISFIED | 01-01 | [ ] | **satisfied** |
| REL-01 | 1 | SATISFIED | 01-02 | [ ] | **satisfied** |
| REL-02 | 1 | SATISFIED | 01-02 | [ ] | **satisfied** |
| REL-03 | 1 | SATISFIED | 01-02 | [ ] | **satisfied** |
| REL-04 | 5 | SATISFIED | 05-01 | [ ] | **satisfied** |
| REL-05 | 5 | SATISFIED | 05-01 | [ ] | **unsatisfied** (integration gap) |
| OBS-01 | 1 | SATISFIED | missing | [ ] | **partial** (integration gap) |
| OBS-02 | 5 | SATISFIED | 05-02 | [ ] | **partial** (integration gap) |
| OBS-03 | 1 | SATISFIED | missing | [ ] | **satisfied** (build-time only) |
| OBS-04 | 2 | SATISFIED | 02-01 | [ ] | **satisfied** |
| OBS-05 | 2 | SATISFIED | 02-03 | [ ] | **satisfied** |
| SCH-01 | 1 | SATISFIED | 01-04 | [ ] | **satisfied** |
| SCH-02 | 1 | SATISFIED | 01-04 | [ ] | **satisfied** |
| SCH-03 | 1 | SATISFIED | 01-04 | [ ] | **satisfied** |
| SCH-04 | 1 | SATISFIED | 01-04 | [ ] | **satisfied** |
| SCH-05 | 1 | SATISFIED | 01-04 | [ ] | **satisfied** |
| MCP-01 | 3 | SATISFIED | 03-02 | [ ] | **satisfied** |
| MCP-02 | 3 | SATISFIED | 03-01 | [ ] | **satisfied** |
| MCP-03 | 3 | SATISFIED | 03-02 | [ ] | **satisfied** |
| MCP-04 | 3 | SATISFIED | 03-03 | [ ] | **satisfied** |
| MCP-05 | 3 | SATISFIED | 03-03 | [ ] | **satisfied** |
| MCP-06 | 3 | SATISFIED | 03-01 | [ ] | **satisfied** |
| A2A-01 | 4 | SATISFIED | 04-02 | [ ] | **satisfied** |
| A2A-02 | 4 | SATISFIED | 04-02 | [ ] | **partial** (integration gap — inbound tasks fail at executeWorkflow) |
| A2A-03 | 4 | SATISFIED | 04-02 | [ ] | **partial** (integration gap — outbound works but inbound never reaches a workflow) |
| A2A-04 | 4 | SATISFIED | 04-01 | [ ] | **satisfied** (task state storage itself works) |
| A2A-05 | 4 | SATISFIED | 04-03 | [ ] | **satisfied** |
| A2A-06 | 4 | SATISFIED | 04-01 | [ ] | **satisfied** (Zod validation fires correctly before the broken path) |
| DOC-01 | 2 | SATISFIED | 02-05 | [ ] | **satisfied** |
| DOC-02 | 2 | SATISFIED | 02-05 | [ ] | **satisfied** |
| DOC-03 | 2 | SATISFIED | 02-05 | [ ] | **satisfied** |
| DOC-04 | 2 | SATISFIED | 02-05 | [ ] | **satisfied** |
| DOC-05 | 2 | SATISFIED | 02-05 | [ ] | **satisfied** |
| DOC-06 | 2 | SATISFIED | missing | [ ] | **satisfied** (7 examples verified) |
| DX-01 | 5 | SATISFIED | 05-03 | [ ] | **satisfied** |
| DX-02 | 2 | SATISFIED | 02-04 | [ ] | **satisfied** |
| DX-03 | 2 | SATISFIED | 02-04 | [ ] | **satisfied** |
| DX-04 | 5 | SATISFIED | 05-07 | [ ] | **satisfied** |
| DX-05 | 5 | SATISFIED | 05-07 | [ ] | **satisfied** |
| TRG-01 | 5 | SATISFIED | missing | [ ] | **satisfied** (NodeCronScheduler verified) |
| TRG-02 | 5 | SATISFIED | missing | [ ] | **satisfied** (WebhookTriggerServer verified) |
| TRG-03 | 5 | SATISFIED | 05-05 | [ ] | **satisfied** |
| TRG-04 | 5 | SATISFIED | 05-05 | [ ] | **partial** (integration gap — token not persisted by default) |
| PER-01 | 5 | SATISFIED | 05-06 | [ ] | **satisfied** |
| PER-02 | 5 | SATISFIED | 05-05 | [ ] | **partial** (tenantContext.store not wired) |
| PER-03 | 5 | SATISFIED | 05-05 | [ ] | **satisfied** |

### Traceability Notes

- **REQUIREMENTS.md checkboxes:** All 50 remain `[ ]` (never updated during execution). Not a gap — checkboxes are a tracking artifact. All requirements are verified through VERIFICATION.md evidence.
- **Missing from SUMMARY frontmatter:** OBS-01, OBS-03, DOC-06, TRG-01, TRG-02 — these requirements were completed by their respective plans but the `requirements-completed` field was omitted from the SUMMARY frontmatter. All 5 have SATISFIED status in their phase VERIFICATION.md with code evidence.
- **Orphaned requirements:** None. All 50 requirements in the traceability table are claimed by at least one plan and verified in at least one VERIFICATION.md.

---

## Integration Gaps (Critical)

### Gap 1: A2A Inbound Flow Non-Functional (HIGH)

**File:** `packages/nodes-a2a/src/WorkflowAgentExecutor.ts:55-58`
**Issue:** `engine.executeWorkflow({ id: workflowId }, inputs)` passes `{ id: workflowId }` instead of a `WorkflowDefinitionV2`. `detectV1Workflow()` evaluates `version: undefined, start: undefined` → returns `true` → `throwIfV1()` throws `V1MigrationError`. All A2A inbound tasks fail immediately.
**Root Cause:** `WorkflowAgentExecutor` assumes the engine can look up a workflow by ID. No such API exists on `IWorkflowEngine`. `startA2AServer()` provides no `workflowRegistry` parameter.
**Fix:** Add a workflow registry/lookup to `startA2AServer()` so the executor can resolve workflow IDs to full `WorkflowDefinitionV2` definitions before calling `executeWorkflow()`.
**Affected:** A2A-02 (inbound task lifecycle), A2A-03 (delegation requires working inbound)

### Gap 2: OTel Workflow Root Spans Never Created (MEDIUM)

**File:** `packages/engine/src/engine/factory.ts:88-103`
**Issue:** `factory.ts` wires `observabilityManager` into node-level hooks (`recordNodeStart`/`recordNodeComplete`) but never calls `onWorkflowStarted()`/`onWorkflowCompleted()`. `TracingManager.startWorkflowTrace()` is never invoked — no workflow-scoped OTel root span.
**Fix:** Call `observabilityManager.onWorkflowStarted()` at start of `executeWorkflow()` and `onWorkflowCompleted()` on finish.
**Affected:** OBS-01 (partial — node hooks work), OBS-02 (no workflow root span in OTLP)

### Gap 3: WaitForApproval Token Not Persisted (MEDIUM)

**File:** `packages/engine/src/engine/factory.ts`
**Issue:** `tenantContext.store` is never assigned by factory. `WaitForApprovalNode` uses `tenantContext?.store?.addAuditEntry()` with optional chaining — silently skips persistence when store is absent.
**Fix:** In `factory.ts`, after `StorageManager` creation, assign `tenantContext.store = storageManager.getStore()`.
**Affected:** TRG-04, PER-02

### Gap 4: AI Rate Limiting Not Enforced (LOW)

**File:** `packages/nodes-ai/src/nodes/ai/` (LlmNode, AgentNode, AiCompletionNode)
**Issue:** `RateLimitManager` instantiated in `WorkflowEngine` and exposed via `getRateLimitManager()`, but no AI node calls `checkLimit()`. `TenantContext.rateLimits.aiRequestsPerMinute` has no effect.
**Fix:** Add `rateLimitManager.checkLimit()` call to AI node execution paths.
**Affected:** REL-05

---

## Working E2E Flows

| # | Flow | Status |
|---|------|--------|
| 1 | Developer install → create workflow → execute → result | COMPLETE |
| 2 | Multi-tenant isolation (secrets, state, concurrency) | COMPLETE |
| 4 | MCP tool node in workflow → MCP server exposing workflows | COMPLETE |
| 6 | Fluent builder → workflow definition → engine execution | COMPLETE |
| 7 | Cron trigger → workflow → webhook trigger | COMPLETE |
| 9 | PostgreSQL persistence through full workflow lifecycle | COMPLETE |

## Broken E2E Flows

| # | Flow | Break Point | Severity |
|---|------|------------|----------|
| 3 | AI workflow → OTel tracing | factory.ts: onWorkflowStarted never called | MEDIUM |
| 5 | A2A inbound → workflow → A2A outbound | WorkflowAgentExecutor: { id } not a WorkflowDefinitionV2 | HIGH |
| 8 | WaitForApproval → pause → resume | factory.ts: tenantContext.store never populated | MEDIUM |

---

## Tech Debt Summary

| Phase | Items |
|-------|-------|
| Phase 1 | RateLimiter `any` types for Convex client (pre-existing); ESLint warn-level rules (intentional) |
| Phase 2 | README TODO for npm badges (deferred to publish) |
| Phase 5 | FallbackAwareProvider not auto-wired in factory (manual construction required); HTTP routes unprotected by design |

**Total:** 5 items across 3 phases — all non-blocking

---

_Audited: 2026-02-22T05:15:00Z_
_Auditor: Claude (audit-milestone orchestrator)_
_Integration checker: Claude (gsd-integration-checker, sonnet)_

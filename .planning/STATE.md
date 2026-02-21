# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-02-21)

**Core value:** Developers can embed production-grade AI workflow orchestration into their TypeScript applications with a single `npm install`
**Current focus:** Phase 1 — Security Hardening + Reliability

## Current Position

Phase: 1 of 5 (Security Hardening + Reliability)
Plan: 2 of 5 in current phase
Status: In progress
Last activity: 2026-02-21 — Plan 01-02 complete (REL-01, REL-02, REL-03 done)

Progress: [██░░░░░░░░] 4% (2/50 plans across all phases)

## Performance Metrics

**Velocity:**
- Total plans completed: 2
- Average duration: ~8 min
- Total execution time: ~16 min

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 01-security-hardening-reliability | 2/5 | ~16 min | ~8 min |

**Recent Trend:**
- Last 5 plans: 01-01 (~8 min), 01-02 (~8 min)
- Trend: Steady

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Init]: Drop V1 workflow schema — pre-1.0, clean break acceptable, maps to SCH-01/SCH-02 in Phase 1
- [Init]: Convex is primary persistence backend — Memory is secondary; Redis/SQLite/File maintained but lower priority
- [Init]: Full MCP ecosystem (tool node + server + A2A) — MCP is becoming the standard; gives instant access to thousands of integrations
- [Init]: Real ParallelNode over removal — true concurrent execution is a core capability, maps to REL-03 in Phase 1
- [01-01]: AgentNode never falls back to new Function() — isolated-vm is mandatory, hard error if not installed (SEC-01)
- [01-01]: HTTP-Referer for OpenRouter omitted entirely when not configured — reads from tenantContext.metadata.properties, not process.env (SEC-05)
- [01-01]: getSecret() takes single key argument — tenantId is scoped into the adapter at construction time
- [01-02]: Selective variable merge after parallel branches — only copy nodeId_result per branch, exclude last_result to avoid last-writer-wins race condition
- [01-02]: ParallelNode uses metadata.parallel=true signal for orchestrator detection — no BaseNode interface changes needed
- [01-02]: WorkflowExecution status type already included completed_with_errors — bug was purely in WorkflowEngine's unconditional assignment

### Pending Todos

None.

### Blockers/Concerns

- [Phase 4]: A2A protocol is at v0.3 — treat as stabilizing, not stable. Plan 04-01 is a dedicated research step before implementation.
- [Phase 5]: OTel AI semantic conventions are in draft as of Feb 2026 — validate current spec state before Phase 5 OTel sprint.
- [Phase 5]: A2A Agent Card signing API surface is not fully documented — verify via SDK source inspection in Phase 4 before relying on it.

## Session Continuity

Last session: 2026-02-21
Stopped at: Completed 01-01-PLAN.md (SEC-01 isolated-vm sandbox, SEC-02 crypto.randomUUID, SEC-05 no hardcoded URLs) — SUMMARY.md created
Resume file: .planning/phases/01-security-hardening-reliability/01-03-PLAN.md

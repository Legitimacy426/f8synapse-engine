# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-02-21)

**Core value:** Developers can embed production-grade AI workflow orchestration into their TypeScript applications with a single `npm install`
**Current focus:** Phase 2 — Test Coverage + Documentation

## Current Position

Phase: 2 of 5 (Test Coverage + Documentation)
Plan: 5 of 6 in current phase (PLAN COMPLETE)
Status: Phase 02 in progress — plan 05 complete
Last activity: 2026-02-21 — Plan 02-05 complete (README, Getting Started, Node Reference, Multi-Tenant Setup, AI Provider Configuration — all 5 docs)

Progress: [████░░░░░░] 20% (10/50 plans across all phases)

## Performance Metrics

**Velocity:**
- Total plans completed: 10 (5 phase-01 + 5 phase-02)
- Average duration: ~7.3 min
- Total execution time: ~73 min

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 01-security-hardening-reliability | 5/5 (DONE) | ~36 min | ~7.2 min |
| 02-test-coverage-documentation | 5/6 (in progress) | ~37 min | ~7.4 min |

**Recent Trend:**
- Last 5 plans: 02-01 (~8 min), 02-02 (~8 min), 02-03 (~8 min), 02-04 (~8 min), 02-05 (~5 min)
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
- [01-03]: ISecretsAdapter aligned to constructor-injected pattern: getSecret(key) not getSecret(tenantId, key) — prevents per-call tenantId spoofing
- [01-03]: InMemorySecretsAdapter simplified to single-tenant (TenantContext at construction) — old multi-tenant Map removed
- [01-03]: RFC 6598 CGN range (100.64/10) included in SSRF protection alongside RFC 1918
- [Phase 01-04]: WorkflowDefinitionV1 type removed entirely — clean break, no backward compatibility shim (pre-1.0 decision)
- [Phase 01-04]: StorageManager.createStore() made async for dynamic import() lazy-loading of Redis/SQLite optional stores
- [Phase 01-05]: ObservabilityManager wired via factory hooks (recordNodeStart/recordNodeComplete) without modifying ExecutionOrchestrator internals
- [Phase 01-05]: ESLint v10 flat config at workspace root — lint script in each package, build depends on lint via turbo.json
- [Phase 01-05]: Math.random() for jitter (backoff) and sampling probability is exempted from no-restricted-syntax — only ID generation is blocked
- [02-01]: Vitest v4 coverage config uses coverage.include (not coverage.all which was removed in v4)
- [02-01]: AgentNode sandbox tests use describe.skipIf when isolated-vm native binary not compiled — real tests, not mocked
- [02-01]: DAGStress tests target ExecutionOrchestrator.executeWorkflow directly with 50 independent nodes (no ParallelNode dependency)
- [02-01]: CheckpointResume tests inject MemoryExecutionStore via createWorkflowEngine factory config.store
- [Phase 02]: validateCircularDependencies builds adjacency list from both structural (next/onError) and data-flow (variable reference) edges — cycles trigger same detection regardless of edge type
- [Phase 02]: DX-03: StorageManager optional dependency errors include exact pnpm install command and createWorkflowEngine() config snippet — no reference to non-existent adapter packages
- [02-05]: docs: node config schemas read directly from TypeScript source — no invented parameters
- [02-05]: docs: multi-tenant guide documents Phase 1 security fixes explicitly as guarantees for developers to rely on
- [02-05]: docs: AI provider guide covers both node-level (LlmNode/AgentNode) and adapter-level (FallbackAwareProvider) fallback patterns

### Pending Todos

None.

### Blockers/Concerns

- [Phase 4]: A2A protocol is at v0.3 — treat as stabilizing, not stable. Plan 04-01 is a dedicated research step before implementation.
- [Phase 5]: OTel AI semantic conventions are in draft as of Feb 2026 — validate current spec state before Phase 5 OTel sprint.
- [Phase 5]: A2A Agent Card signing API surface is not fully documented — verify via SDK source inspection in Phase 4 before relying on it.

## Session Continuity

Last session: 2026-02-21
Stopped at: Completed 02-05-PLAN.md (README, Getting Started, Node Reference, Multi-Tenant Setup, AI Provider Configuration) — SUMMARY.md created.
Resume file: .planning/phases/02-test-coverage-documentation/02-06-PLAN.md (Phase 2 final plan)

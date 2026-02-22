# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-02-21)

**Core value:** Developers can embed production-grade AI workflow orchestration into their TypeScript applications with a single `npm install`
**Current focus:** Phase 4 — A2A Integration (Phase 3 complete)

## Current Position

Phase: 3 of 5 (MCP Integration)
Plan: 03-03 complete (plan 3 of 3 in current phase) — Phase 03 DONE
Status: Phase 03 complete — 3/3 plans done; ready for Phase 04
Last activity: 2026-02-22 — Plan 03-03 complete (startMcpServer via McpServer+StdioServerTransport; MCP-04 and MCP-05 complete; 7 unit tests)

Progress: [██████░░░░] 30% (15/50 plans across all phases)

## Performance Metrics

**Velocity:**
- Total plans completed: 14 (5 phase-01 + 6 phase-02 + 2 phase-03)
- Average duration: ~6.6 min
- Total execution time: ~92 min

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 01-security-hardening-reliability | 5/5 (DONE) | ~36 min | ~7.2 min |
| 02-test-coverage-documentation | 6/6 (DONE) | ~51 min | ~8.5 min |
| 03-mcp-integration | 3/3 (DONE) | ~7 min | ~2.3 min |

**Recent Trend:**
- Last 5 plans: 02-04 (~8 min), 02-05 (~5 min), 02-06 (~16 min), 03-01 (~2 min), 03-02 (~3 min)
- Trend: Steady

**Performance Metrics Table:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 02 P06 | 960s | 2 tasks | 10 files |
| Phase 02 P03 | 2025 | 1 tasks | 2 files |
| Phase 03 P01 | 125s | 2 tasks | 7 files |
| Phase 03 P02 | 181 | 2 tasks | 6 files |
| Phase 03 P03 | 145 | 2 tasks | 3 files |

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
- [02-02]: ConditionalNode and HttpRequestNode tested via inline engine-compatible implementations — avoids cross-package import issues in engine test suite
- [02-02]: SSRFError messages match /Blocked/ pattern (not /SSRF/) — error messages use "Blocked private IP", "Blocked localhost", "Blocked metadata endpoint" format
- [02-02]: DX-03 StorageManager tests use try/catch pattern — stores can be imported without optional deps; error only thrown when deps are missing
- [Phase 02-06]: examples/tsconfig.json with path mappings resolves workspace packages for tsx without requiring pnpm link — enables running examples from repo root
- [Phase 02-06]: 07-checkpoint-resume uses engine.getExecutionCheckpoints(executionId) to get checkpoint IDs — resumeFromCheckpoint takes checkpoint.id not execution.id
- [Phase 02]: vitest v4 coverage thresholds only enforce when placed under test.coverage, not top-level coverage key
- [Phase 02]: coverage.exclude extended to omit interface files, optional adapters (Convex/Redis/SQLite/File), and observability infra to maintain 30% threshold accuracy for core engine code
- [03-01]: IMcpClientManager defined in engine/types.ts with no MCP SDK imports — getClient returns Promise<unknown> to avoid SDK type coupling; McpClientManager in nodes-mcp returns Promise<Client> which satisfies Promise<unknown>
- [03-01]: @modelcontextprotocol/sdk@^1.26.0 pinned to v1 stable — v2 split-package pre-alpha on main branch as of Feb 2026
- [03-01]: registerMcpNodes() is a placeholder in 03-01 — McpToolNode registration deferred to 03-02
- [Phase 03]: McpToolNode uses (client as any).callTool() — getClient() returns Promise<unknown> from IMcpClientManager; cast is intentional and contained in nodes-mcp leaf package
- [Phase 03]: MCP SDK constructor mocks use regular function keyword in vi.fn().mockImplementation() — arrow functions are not constructable with new keyword
- [Phase 03]: inputSchema built as empty object {} when workflow has no inputs — registerTool accepts empty shape cleanly
- [Phase 03]: Zod schema maps all MCP inputs to z.string() (required) or z.string().optional() — type-agnostic for MCP tool interface; engine validateInputs handles actual types
- [Phase 03]: McpServerAdapter test 7 reads source file for console.log assertion — source inspection is durable for MCP-05 enforcement (runtime mock wouldn't catch future additions)

### Pending Todos

None.

### Blockers/Concerns

- [Phase 4]: A2A protocol is at v0.3 — treat as stabilizing, not stable. Plan 04-01 is a dedicated research step before implementation.
- [Phase 5]: OTel AI semantic conventions are in draft as of Feb 2026 — validate current spec state before Phase 5 OTel sprint.
- [Phase 5]: A2A Agent Card signing API surface is not fully documented — verify via SDK source inspection in Phase 4 before relying on it.

## Session Continuity

Last session: 2026-02-22
Stopped at: Completed 03-03-PLAN.md (startMcpServer via McpServer+StdioServerTransport; MCP-04+MCP-05 complete; Phase 03 fully done)
Resume file: Next phase — 04 (A2A Integration); start with 04-01 research plan

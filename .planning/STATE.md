# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-02-21)

**Core value:** Developers can embed production-grade AI workflow orchestration into their TypeScript applications with a single `npm install`
**Current focus:** Phase 7 — Documentation Gap Closure

## Current Position

Phase: 7 of 7 (Documentation Gap Closure)
Plan: 3 of 3 complete (07-03 done: advanced-features.md + examples 08+09; DX-01, OBS-02, TRG-01, TRG-02 closed)
Status: Phase 7 COMPLETE — all 3 plans done (README fixes, node-reference 25 types, advanced features docs)
Last activity: 2026-02-22 — 07-03 complete: docs/advanced-features.md, examples/08-fluent-builder.ts, examples/09-otel-tracing.ts

Progress: [██████████] 100% (29/29 plans across phases 1-5); gap closure phases 6-7 pending

## Performance Metrics

**Velocity:**
- Total plans completed: 29 (5 phase-01 + 6 phase-02 + 3 phase-03 + 3 phase-04 + 7 phase-05 DONE)
- Average duration: ~5.6 min
- Total execution time: ~111 min

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 01-security-hardening-reliability | 5/5 (DONE) | ~36 min | ~7.2 min |
| 02-test-coverage-documentation | 6/6 (DONE) | ~51 min | ~8.5 min |
| 03-mcp-integration | 3/3 (DONE) | ~7 min | ~2.3 min |
| 04-a2a-agent-interoperability | 3/3 (DONE) | ~9 min | ~3.0 min |
| 05-dx-ecosystem-publish | 7/7 (DONE) | ~17 min | ~2.4 min |

**Recent Trend:**
- Last 5 plans: 04-02 (~3 min), 04-03 (~3 min), 05-01 (~3 min), 05-04 (~2.4 min), steady
- Trend: Steady

**Performance Metrics Table:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 02 P06 | 960s | 2 tasks | 10 files |
| Phase 02 P03 | 2025 | 1 tasks | 2 files |
| Phase 03 P01 | 125s | 2 tasks | 7 files |
| Phase 03 P02 | 181 | 2 tasks | 6 files |
| Phase 03 P03 | 145 | 2 tasks | 3 files |
| Phase 04 P01 | 180 | 2 tasks | 11 files |
| Phase 04 P03 | 158 | 1 tasks | 4 files |
| Phase 04 P02 | 360 | 2 tasks | 6 files |
| Phase 05-dx-ecosystem-publish P01 | 180 | 2 tasks | 6 files |
| Phase 05-dx-ecosystem-publish P04 | 144 | 2 tasks | 7 files |
| Phase 05-dx-ecosystem-publish P02 | 404 | 2 tasks | 5 files |
| Phase 05-dx-ecosystem-publish P07 | 480 | 2 tasks | 1 files |
| Phase 06-security-reliability-gap-closure P01 | 109 | 2 tasks | 2 files |
| Phase 06-security-reliability-gap-closure P02 | 240 | 2 tasks | 2 files |
| Phase 06-security-reliability-gap-closure P03 | 252 | 2 tasks | 6 files |
| Phase 07-documentation-gap-closure P02 | 61 | 1 tasks | 1 files |
| Phase 07-documentation-gap-closure P01 | 98 | 2 tasks | 2 files |
| Phase 07-documentation-gap-closure P03 | 153 | 2 tasks | 4 files |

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
- [Phase 04]: IA2AClientManager returns Promise<unknown> — engine stays @a2a-js/sdk-free, mirrors IMcpClientManager pattern
- [Phase 04]: StorageManagerTaskStore wraps IExecutionStore directly for testability; a2a_task__ prefix namespaces A2A entries
- [Phase 04]: WorkflowAgentExecutor Zod regex /^[a-zA-Z0-9_-]+$/ on workflowId prevents path traversal and injection (A2A-06)
- [Phase 04]: flattenedVerify requires base64url string payload (not Uint8Array) — reconstructed from canonical JSON during verification
- [Phase 04]: generateKeyPair requires extractable:true for exportPKCS8/exportSPKI (Web Crypto API constraint)
- [Phase 04]: AgentCard signing strips existing signatures before JCS canonicalization to avoid circular hash dependency
- [Phase 04]: A2AClientManager uses single ClientFactory with createFromUrl() per URL — factory handles Agent Card fetch and transport negotiation
- [Phase 04]: vi.hoisted() for constructor mocks in vitest avoids ReferenceError from hoisting; regular function keyword required (arrow functions not constructable with new)
- [Phase 04]: A2AAgentNode uses (client as any).sendMessage() — IA2AClientManager.getClient() returns Promise<unknown>; cast contained in nodes-a2a leaf package (mirrors McpToolNode pattern)
- [05-01]: ConcurrencyManager is per-WorkflowEngine-instance (per-tenant) — semaphores are created once for the engine lifetime, not per-call
- [05-01]: getRateLimitManager() getter exposes RateLimitManager to AI nodes without changing TenantContext interface
- [05-01]: gatedRunExecution wraps runExecution transparently — executeWorkflow signature unchanged, fire-and-forget callers unaffected
- [05-01]: Semaphore queue uses shift() not pop() for FIFO to prevent starvation under sustained load
- [05-04]: NodeCronScheduler.destroy() stops all tasks on shutdown — cleanup for long-running server processes
- [05-04]: WebhookTriggerServer wraps eventBus.publish in try/catch — returns 500 on failure, no uncaught rejections
- [05-04]: WebhookTriggerServer.app exposed as public readonly — enables supertest integration testing without port binding
- [05-04]: express added as production dependency of nodes-core — trigger is a first-class API feature, not optional
- [Phase 05-dx-ecosystem-publish]: @opentelemetry/api is hard dep; SDK packages are optional peers — engine importable without SDK, peers only needed when initializeOtlpTracing() called
- [Phase 05-dx-ecosystem-publish]: gen_ai.* OTel attributes use string literals — SEMATTRS_GEN_AI_* constants are draft/experimental in semconv as of Feb 2026
- [Phase 05-dx-ecosystem-publish]: vi.hoisted() required for mock variables inside vi.mock() factory in vitest — regular declarations inaccessible due to hoisting
- [05-07]: No package.json fixes needed — all 9 packages already had correct exports maps, publishConfig, and files arrays from prior plans
- [05-07]: Changeset uses minor bump for all packages — 0.0.0 to 0.1.0 initial public release; pnpm pack correctly rewrites workspace:* to real versions in tarballs
- [Phase 06]: [06-02]: McpClientManager allowedCommands=undefined → null sentinel (open policy), [] → Set([]) (deny all)
- [Phase 06]: [06-02]: Allowlist check placed after cache lookup — security boundary is at first-connect time
- [Phase 06-security-reliability-gap-closure]: [06-01]: SSRF guard runs before cache.get() in A2AClientManager — prevents previously-cached malicious URL from bypassing validation on repeat calls
- [Phase 06-security-reliability-gap-closure]: [06-01]: SSRFError re-thrown as plain Error with 'A2A agent URL blocked by SSRF protection:' prefix — manager class throws (not returns NodeResult like HttpRequestNode)
- [Phase 06-security-reliability-gap-closure]: Rate limit guard placed as FIRST check in execute() for all AI nodes — cheapest check short-circuits before config validation and provider calls
- [Phase 06-security-reliability-gap-closure]: Optional chaining tenantContext.engine?.getRateLimitManager() in AI nodes — engine field is optional, nodes work without full engine context (test environments)
- [Phase 07-01]: README Quick Example uses storage: { provider: 'memory' } config pattern (not MemoryExecutionStore) — keeps quick example to 2 imports, consistent with examples/01-hello-world.ts; getting-started.md retains MemoryExecutionStore for educational completeness
- [Phase 07-02]: node-reference.md extended from 22 to 25 node types; mcp_tool/a2a_agent/wait_for_approval config schemas derived from TypeScript interfaces; MCP and A2A nodes in dedicated top-level sections
- [Phase 07-documentation-gap-closure]: docs/advanced-features.md API signatures verified against TypeScript source — no invented methods
- [Phase 07-documentation-gap-closure]: 09-otel-tracing example uses graceful degradation for missing OTel peer deps (catch + warn, not crash)

### Pending Todos

None.

### Blockers/Concerns

## Session Continuity

Last session: 2026-02-22
Stopped at: Completed 07-03-PLAN.md (advanced-features.md + examples 08+09; DX-01, OBS-02, TRG-01, TRG-02 closed; Phase 07 COMPLETE)
Resume file: Phase 7 plan 1 of 3 done; next: 07-02 (node-reference 25 types) and 07-03 (advanced features docs)

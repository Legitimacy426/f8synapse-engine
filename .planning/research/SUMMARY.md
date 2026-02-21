# Project Research Summary

**Project:** f8synapse-engine
**Domain:** TypeScript AI Workflow Engine — MCP + A2A + Security + Testing milestone
**Researched:** 2026-02-21
**Confidence:** MEDIUM-HIGH

## Executive Summary

f8synapse-engine is a production-grade, embeddable TypeScript AI workflow engine targeting SaaS builders who need multi-tenant AI automation without building from scratch. The engine has a strong existing foundation — 22 node types, multi-provider AI fallback, checkpoint/resume, circuit breakers, and 5 persistence backends — but contains critical pre-publish blockers: an RCE vulnerability in `AgentNode` via `new Function()`, non-cryptographic UUID generation, cross-tenant secret leakage via `EnvSecretsAdapter`, and a completely unwired `ObservabilityManager`. These are not enhancements; they are correctness and security gaps that must be resolved before any public npm presence.

The recommended approach for this milestone is a hardening-first, extend-second structure. Security fixes are day-one work and unblock everything downstream. MCP integration (`@modelcontextprotocol/sdk@^1.27.0`) represents the single highest-leverage feature addition — it gives the engine access to 1,000+ community integrations without building them. A2A protocol support (`@a2a-js/sdk@^0.3.10`) provides agent interoperability, but the protocol is still at v0.3 and should be treated as stabilizing, not stable. Both are additive packages that keep the engine lean through the monorepo structure.

The primary risks are architectural: the DAG parallel execution engine has a race condition that corrupts shared state under concurrent load, `ParallelNode` is a registered stub that silently does nothing, and the dependency graph in `buildDependencyMap()` uses a flawed cache key that causes stale dependency maps for multi-workflow deployments. These structural issues will surface immediately in production if not resolved before the first npm publish. The mitigation strategy is clear: fix all critical pitfalls in Phase 1, wire observability and ESLint enforcement in the same phase to prevent regression, then extend with MCP, A2A, and DX features in subsequent phases.

## Key Findings

### Recommended Stack

The existing stack (TypeScript 5.9.3, Node.js v22, pnpm, Turborepo, Vitest, Zod v4) is locked and not changing. New additions for this milestone are targeted and well-justified. The `@modelcontextprotocol/sdk@^1.27.0` is the official Anthropic SDK and confirmed compatible with the project's existing Zod v4.3.5. `@a2a-js/sdk@^0.3.10` is the official Linux Foundation A2A SDK; treat it as stabilizing given the protocol is at v0.3. ESLint v10 (just released Feb 2026) with `typescript-eslint@^8.56.0` and `eslint-plugin-security@^3.0.1` fills a critical gap — the monorepo has no linting, which is how `new Function()` and `Math.random()` survived undetected. Vitest upgrade from v3 to v4.0.18 delivers more accurate V8 coverage numbers, which matters when going from 6% to a meaningful coverage target.

**Core technologies:**
- `@modelcontextprotocol/sdk@^1.27.0`: Official MCP client + server — 1,000+ community integrations via single SDK; Zod v4 compatible; HIGH confidence
- `@a2a-js/sdk@^0.3.10`: Official A2A agent interoperability protocol — 50+ vendor support, Linux Foundation backing; MEDIUM confidence (protocol v0.3)
- `isolated-vm@^6.0.2` (already present): Sandbox for untrusted code — replace `new Function()` in AgentNode; vm2 has critical CVE-2026-22709, do not use alternatives
- `eslint@^10.0.1` + `typescript-eslint@^8.56.0` + `eslint-plugin-security@^3.0.1`: Fill the linting gap; flat config only (no `.eslintrc`); run via Turborepo
- `vitest@^4.0.18`: Upgrade from v3; AST-based V8 coverage now default; no breaking changes for this project
- `node:crypto.randomUUID()`: Replace `Math.random()` UUID generation; zero dependencies, Node v22 built-in, 3x faster

**What NOT to use:**
- `vm2`: Critical sandbox escape CVE (CVSS 9.8), abandoned
- `new Function()` for untrusted code: No isolation whatsoever
- `.eslintrc` config files: Removed in ESLint v10
- MCP SDK v2 pre-alpha: Not production-ready

### Expected Features

The milestone scope is hardening + strategic extension of an already-functional engine.

**Must have (table stakes — pre-publish blockers):**
- AgentNode RCE fix via `isolated-vm` — `new Function()` with user strings is an immediate publish blocker
- `crypto.randomUUID()` replacement — Math.random UUIDs are predictable in multi-tenant SaaS
- EnvSecretsAdapter tenant isolation — cross-tenant secret leakage breaks the multi-tenant promise
- SSRF protection wired into HttpRequestNode — `security.ts` utilities exist but are disconnected
- DAG parallel execution race condition fix — `Promise.all` on shared mutable state corrupts execution under load
- `resumeFromCheckpoint` status bug fix — unconditionally sets `completed`, ignoring errors
- ObservabilityManager wired into execution path — built but never called
- Test coverage from 6% to >30% for engine package
- Peer/optional dependencies declared correctly — `ioredis` and `sqlite3` cause silent install failures
- V1 workflow schema deprecated (V2 only, with migration util)

**Should have (competitive positioning):**
- MCP Tool Node (`McpToolNode`) — highest-leverage new feature, first-mover advantage, unlocks 1,000+ integrations
- Human-in-the-loop (`WaitForApprovalNode`) — enterprise AI safety, checkpoint/resume infrastructure already exists
- Cron/scheduled triggers — `IScheduler` interface exists but is unimplemented
- TypeScript fluent builder API — DX for code-first workflow authoring (Trigger.dev's primary differentiator)
- OpenTelemetry export — wire existing TracingManager to OTLP; Inngest/Trigger.dev both ship this
- Per-tenant concurrency limits — prevent one tenant from starving others
- Webhook/event triggers — `IEventBus` exists but has no HTTP webhook implementation
- PostgreSQL adapter — most common SaaS persistence stack is absent

**Defer (post-PMF):**
- A2A Agent Card publisher + Caller Node — protocol at v0.3, spec still maturing; revisit at 6-month mark
- Per-tenant AI token budgets — requires instrumentation across all AI nodes; high value, high complexity
- Execution replay / time-travel debugging — needs high test coverage to validate correctly
- Streaming SSE events — requires HTTP server adapter decision first
- Visual drag-and-drop workflow builder — explicitly NOT building; n8n owns this with $240M and 162K stars

**Competitive position:**
- f8synapse is first-mover on MCP integration (no competitor has it)
- f8synapse is first-mover on A2A protocol (no competitor has it)
- Multi-provider AI fallback is a native differentiator (competitors have none)
- Multi-tenant isolation as a first-class feature is unique in embeddable engines

### Architecture Approach

The engine follows a clean layered architecture with a plugin-based node registry, adapter-pattern persistence, and tenant-scoped dependency injection via `TenantContext`. The key structural changes for this milestone are: (1) fix `ExecutionOrchestrator.executeDAG()` with immutable snapshot parallel execution — each parallel node receives a deep clone of execution state and returns deltas that are merged deterministically after `Promise.all` settles; (2) wire `ObservabilityManager` into `WorkflowEngine.createOrchestratorWithHooks()` via existing `ExecutionHooks` interface using fire-and-forget to avoid blocking the execution path; (3) add `McpClientManager` (per-tenant, lazy-connect pool) to `TenantContext`; (4) add `A2AServer` + `TaskManager` to the engine's HTTP layer for inbound A2A task handling. New packages follow the separation principle: `nodes-mcp` isolates MCP dependencies so consumers who don't need MCP don't install `@modelcontextprotocol/sdk`.

**Major components:**
1. `ExecutionOrchestrator` (fix DAG) — sequential + parallel workflow execution with immutable snapshot pattern
2. `ObservabilityManager` (wire in) — metrics, tracing, health; integrate via `ExecutionHooks.beforeNode/afterNode`
3. `McpClientManager` (new, in engine) — per-tenant MCP client pool; lazy connect; lifecycle tied to TenantContext
4. `McpToolNode` (new package: `nodes-mcp`) — outbound MCP tool calls; keeps MCP SDK out of engine core
5. `A2AServer` + `TaskManager` (new, in engine HTTP layer) — inbound A2A task lifecycle; state stored in existing `StorageManager`
6. `A2AAgentNode` (new, in `nodes-ai`) — outbound A2A agent delegation via A2AClient
7. ESLint flat config (new, root) — enforces `no-eval`, `no-new-func`, security rules across all packages

### Critical Pitfalls

1. **AgentNode RCE via `new Function()`** — replace immediately with `isolated-vm` Isolate (same pattern as CodeNode); this is a pre-publish blocker that ends credibility if discovered post-launch
2. **DAG race condition on shared execution state** — use immutable snapshot + merge-after-completion; `last_result` as a global accumulator must be removed from the parallel path entirely
3. **EnvSecretsAdapter cross-tenant secret leak** — remove the global `process.env` fallback or make it explicit opt-in with `allowGlobalFallback: false` as default; document as single-tenant-only
4. **MCP STDIO stdout contamination** — any `console.log` in the MCP server package corrupts the JSON-RPC stream; all logging must go to `stderr`; enforce with a package-level constraint and integration test using MCP Inspector
5. **`workspace:*` protocol must not escape into npm tarball** — always `pnpm publish`, run `publint` in CI, verify with `pnpm pack --dry-run` before any release

## Implications for Roadmap

Based on combined research, a 5-phase structure is recommended. Security fixes are non-negotiable first. MCP is the highest-leverage new feature and is independent of A2A. A2A follows because you need to understand the server-side protocol before implementing the client-side caller. DX and ecosystem features come last, after the core is hardened.

### Phase 1: Security Hardening + Reliability Fixes

**Rationale:** Five critical/high-severity issues must be fixed before any public presence. These are not enhancements — they are correctness bugs and security vulnerabilities in an engine that processes untrusted user code in a multi-tenant context. ESLint is introduced here to prevent regression. ObservabilityManager is wired here because disconnected observability gives a false sense of completeness and is a reliability gap.

**Delivers:** A publishable engine core — safe to embed, correct execution semantics, observable, and lint-enforced against future regressions.

**Addresses (from FEATURES.md P1 list):**
- AgentNode RCE fix via `isolated-vm`
- `crypto.randomUUID()` replacement
- EnvSecretsAdapter tenant isolation fix
- SSRF protection wired into HttpRequestNode
- DAG parallel execution race condition fix (immutable snapshot pattern)
- `resumeFromCheckpoint` status bug fix
- ObservabilityManager wired into execution path
- `ParallelNode` stub: implement real orchestrator support or remove from registry
- `resumeFromCheckpoint` circular dependency in TenantContext.engine
- V1 schema deprecated, V2 as single format
- Peer/optional deps declared correctly
- Hardcoded `NEXT_PUBLIC_APP_URL` removed from AgentNode

**ESLint added here:** `no-eval`, `no-new-func`, `eslint-plugin-security` rules prevent future regressions.

**Avoids (from PITFALLS.md):** Pitfalls 1 (RCE), 3 (checkpoint status), 4 (EnvSecrets), 5 (Math.random), 12 (ParallelNode no-op), 15 (ObservabilityManager disconnected), 16 (hardcoded URL)

**Research flag:** Standard patterns — no additional research needed. Fixes are well-understood from codebase inspection.

---

### Phase 2: Test Coverage Foundation

**Rationale:** The engine currently has 6% test coverage across 102 source files — 4 test files. Shipping Phase 1 security fixes without tests means they are unverifiable and likely to regress. A test coverage floor must be established before building net-new features in Phase 3+. Vitest upgrade to v4 happens here to get accurate V8 coverage numbers.

**Delivers:** >30% test coverage for the engine package, verified with Vitest v4's AST-based V8 coverage. All Phase 1 fixes have regression tests. Coverage threshold enforced in CI.

**Addresses (from FEATURES.md):**
- Test coverage >30% for engine package
- WorkflowEngine, StorageManager, ExecutionOrchestrator, HttpRequestNode, CodeNode, ConditionalNode test priority

**Priority test targets:**
- Security tests: attempt `process.env` access from AgentNode tool implementation; assert failure
- Parallel execution stress test: 50 concurrent nodes; assert no state corruption
- Checkpoint/resume: resume where post-resume node fails; assert `completed_with_errors`
- Multi-tenant secrets: Tenant A cannot read Tenant B's secrets

**Avoids:** Pitfall 20 (ESM/CJS type conflicts — run `publint` in CI here), Pitfall 10 (`workspace:*` escape — verify with `pnpm pack --dry-run`)

**Research flag:** Standard patterns — Vitest v4 migration guide is documented; no additional research needed.

---

### Phase 3: MCP Integration

**Rationale:** MCP Tool Node is the single highest-leverage new feature (access to 1,000+ community integrations, first-mover advantage over all competitors). It is independent of A2A — no protocol dependencies between them. The new `nodes-mcp` package isolates MCP SDK from engine core so consumers who don't need MCP don't install `@modelcontextprotocol/sdk`. McpClientManager lives in engine (needs TenantContext lifecycle); McpToolNode lives in `nodes-mcp` (optional dependency).

**Delivers:** `@f8synapse/nodes-mcp` package with `McpToolNode` (outbound MCP tool calls) and optionally `McpServerAdapter` (exposing engine workflows as MCP tools for Claude Desktop/Cursor embedding). MCP client pooling per tenant via `McpClientManager`.

**Uses (from STACK.md):**
- `@modelcontextprotocol/sdk@^1.27.0` in `nodes-mcp` only
- `StdioClientTransport` for local MCP servers; `StreamableHTTPClientTransport` for HTTP-based servers
- `StdioServerTransport` for CLI embedding (if McpServerAdapter implemented)

**Implements (from ARCHITECTURE.md):**
- `McpClientManager` added to TenantContext (lazy-connect, per-tenant pool)
- `McpToolNode` in new `nodes-mcp` package
- Tool names prefixed `{serverName}__{toolName}` to prevent namespace collisions

**Avoids:** Pitfall 6 (stdout contamination — all MCP server logging to stderr, enforced with integration test using MCP Inspector), Pitfall 13 (tool schema overlap — server-name prefixing from day one)

**Research flag:** May benefit from `/gsd:research-phase` for MCP transport edge cases and MCP Inspector testing patterns, but official SDK docs cover the core patterns adequately.

---

### Phase 4: A2A Agent Interoperability

**Rationale:** A2A follows MCP because you need to understand the inbound server protocol before building the outbound client caller. The TaskManager/A2AServer implements the server side (engine receives A2A tasks); A2AAgentNode implements the client side (engine delegates to remote A2A agents). The A2A protocol is at v0.3 — stabilizing but not fully stable — so implementation should be conservative and avoid the most experimental features.

**Delivers:** A2A server exposure (AgentCard endpoint, task lifecycle management, SSE streaming for task updates) and A2A Agent Caller Node for multi-agent orchestration. Engine becomes a first-class citizen in multi-agent ecosystems.

**Uses (from STACK.md):**
- `@a2a-js/sdk@^0.3.10` for both server and client
- HTTP+JSON/REST transport (not gRPC — adds heavy dependencies)
- StorageManager for durable task state persistence (survives server restarts)

**Implements (from ARCHITECTURE.md):**
- `A2AServer` + `TaskManager` in engine HTTP layer
- `A2AAgentNode` in `nodes-ai` (or new `nodes-a2a` package)
- `IA2ATaskStore` extending `IExecutionStore`

**Avoids:** Pitfall 8 (A2A Agent Card spoofing — sign cards from initial implementation), Pitfall 18 (A2A prompt injection — Zod schema validation on all task inputs), Anti-Pattern 2 (A2A tasks without durable state — use StorageManager)

**Research flag:** Needs `/gsd:research-phase` — A2A protocol at v0.3 has limited real-world implementation documentation. Card signing utilities and SSE task streaming patterns should be researched against the current `@a2a-js/sdk` source before implementation.

---

### Phase 5: DX, Observability, and Ecosystem Extensions

**Rationale:** With the core hardened and protocol integrations shipped, Phase 5 delivers the DX and ecosystem features that make f8synapse competitive with Inngest and Trigger.dev for developer experience. These are independent of each other and can be parallelized. PostgreSQL adapter unlocks the most common SaaS persistence stack.

**Delivers:** TypeScript fluent builder API, OpenTelemetry OTLP export, cron/scheduled triggers, webhook/event triggers, per-tenant concurrency limits, PostgreSQL adapter, Human-in-the-loop (`WaitForApprovalNode`), and correct peer dependency documentation.

**Addresses (from FEATURES.md P2 list):**
- Cron/scheduled triggers — implement `IScheduler` with node-cron
- TypeScript fluent builder API — V2 schema only (V1 deprecated in Phase 1)
- OpenTelemetry OTLP export — wire TracingManager to `@opentelemetry/sdk-node`
- Per-tenant concurrency limits — prevent tenant A from starving tenant B
- Webhook/event triggers — HTTP webhook receiver mapped to `IEventBus`
- PostgreSQL adapter (`@f8synapse/adapter-postgres`) — `pg` or `drizzle-orm`
- `WaitForApprovalNode` — checkpoint/resume infrastructure already exists from Phase 1

**Avoids:** Pitfall 7 (LangChain bundled as hard dep — move to peerDependencies during adapter extraction), Pitfall 14 (ioredis required for all nodes-core users — move to optionalDependencies)

**Research flag:** PostgreSQL adapter pattern is standard (drizzle-orm or pg); no additional research needed. OpenTelemetry async workflow trace propagation patterns may benefit from checking current OTel AI semantic conventions (draft spec — MEDIUM confidence in research).

---

### Phase Ordering Rationale

- **Security before features:** `new Function()` RCE and cross-tenant secret leakage are pre-publish blockers. Building MCP/A2A on top of a vulnerable foundation would require security patches mid-ecosystem-integration.
- **Tests before net-new:** Going from 6% to >30% coverage before adding features ensures Phase 1 fixes don't silently regress. The parallel execution fix especially requires stress testing to verify correctness.
- **MCP before A2A:** MCP is independent, lower protocol risk (v1.x stable), and higher immediate value (1,000+ integrations vs. A2A's emerging ecosystem). A2A's server-client dependency also means the server-side must be understood first.
- **DX last:** Fluent builder API, OTel export, and PostgreSQL adapter are high-value but zero blocking dependencies on other features. They ship cleanest after the core is stable.

### Research Flags

Phases likely needing deeper research during planning:
- **Phase 4 (A2A):** A2A protocol at v0.3 has limited real-world implementation references. Agent Card signing utilities in `@a2a-js/sdk` and SSE streaming semantics should be researched against current SDK source before sprint planning. The spec could shift before 1.0.
- **Phase 5 (OpenTelemetry):** OTel AI agent semantic conventions are in draft as of Feb 2026. Validate current state of `@opentelemetry/sdk-node` AI instrumentation before the OTel sprint.

Phases with standard patterns (skip research-phase):
- **Phase 1 (Security):** All fixes are directly identified from source code inspection. Patterns (isolated-vm, crypto.randomUUID) are well-documented.
- **Phase 2 (Testing):** Vitest v4 migration guide is complete and documented. Coverage thresholds are a configuration decision.
- **Phase 3 (MCP):** Official MCP TypeScript SDK has comprehensive documentation and examples. Transport choices and client pooling patterns are well-understood.
- **Phase 5 (PostgreSQL/Cron/Webhooks):** All standard patterns with mature library support.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | MCP SDK v1.27.0 confirmed on GitHub Feb 2026. ESLint v10 release verified. Vitest v4.0.18 confirmed. vm2 CVE documented. isolated-vm is the established alternative. Hono recommendation is MEDIUM (docs not directly checked). |
| Features | MEDIUM-HIGH | Must-have features verified via direct source code inspection of the existing engine. Competitor features verified via official docs (Inngest, Trigger.dev, LangGraph). MCP/A2A features from official specifications. |
| Architecture | HIGH (existing) / MEDIUM (new) | Existing architecture from direct source code inspection — HIGH confidence. MCP/A2A integration patterns inferred from official specs and SDK examples — MEDIUM confidence. |
| Pitfalls | HIGH | Critical pitfalls (RCE, race condition, secret leak) verified from direct code review. MCP STDIO contamination from official MCP docs + community reports. A2A security pitfalls from Semgrep security engineer analysis. |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

- **A2A SDK version confidence:** `@a2a-js/sdk@0.3.10` version was confirmed via npm search summary, not direct package page — verify before pinning in package.json
- **Hono framework version:** MEDIUM confidence only; verify latest stable version and Node.js v22 compatibility before adopting for MCP/A2A HTTP transport
- **OTel AI semantic conventions maturity:** Draft spec as of Feb 2026; check current state before Phase 5 OpenTelemetry sprint to avoid implementing against a spec that changes
- **A2A Agent Card signing API:** SDK signing utility API surface is not fully documented publicly; needs direct SDK source inspection before Phase 4 sprint planning
- **`@f8synapse/adapter-postgres` schema design:** No research done on PostgreSQL schema for execution/task state; needs design work in Phase 5 planning
- **Test coverage baseline:** Current 6% is from 4 test files; need to run `vitest --coverage` to get the actual per-file coverage map before Phase 2 sprint planning

## Sources

### Primary (HIGH confidence)
- [modelcontextprotocol/typescript-sdk GitHub](https://github.com/modelcontextprotocol/typescript-sdk) — v1.27.0 release, Zod v4 compat, transport types
- [MCP Build Server Docs](https://modelcontextprotocol.io/docs/develop/build-server) — TypeScript server/client usage patterns
- [ESLint v10.0.0 release blog](https://eslint.org/blog/2026/02/eslint-v10.0.0-released/) — breaking changes, Node.js requirements
- [typescript-eslint dependency versions](https://typescript-eslint.io/users/dependency-versions/) — ESLint v10 support confirmed, v8.56.0 current
- [Vitest 4.0 announcement](https://vitest.dev/blog/vitest-4) — v4.0.18 latest, V8 AST coverage
- [vm2 CVE-2026-22709](https://www.endorlabs.com/learn/cve-2026-22709-critical-sandbox-escape-in-vm2-enables-arbitrary-code-execution) — CVSS 9.8 sandbox escape
- [A2A Google Announcement](https://developers.googleblog.com/en/a2a-a-new-era-of-agent-interoperability/) — primary source for protocol legitimacy
- Source code inspection: `/packages/engine/src/` (direct) — RCE, race condition, checkpoint bug, ObservabilityManager gap
- [f8synapse technical assessment](../../../analysis/04-TECHNICAL-ASSESSMENT.md) — source-of-truth for existing bug identification

### Secondary (MEDIUM confidence)
- [a2aproject/a2a-js GitHub](https://github.com/a2aproject/a2a-js) — official A2A JS SDK, transports, AgentCard
- [@a2a-js/sdk npm](https://www.npmjs.com/package/@a2a-js/sdk) — version 0.3.10, 66 dependents (from search summary)
- [A2A Protocol Specification v0.3.0](https://a2a-protocol.org/latest/specification/) — agent card format, task lifecycle
- [A Security Engineer's Guide to the A2A Protocol — Semgrep](https://semgrep.dev/blog/2025/a-security-engineers-guide-to-the-a2a-protocol/) — A2A security pitfalls
- [MCP implementation pitfalls — Nearform](https://nearform.com/digital-community/implementing-model-context-protocol-mcp-tips-tricks-and-pitfalls/) — STDIO stdout contamination
- [Inngest User-Defined Workflows](https://www.inngest.com/docs/guides/user-defined-workflows) — competitor feature analysis
- [OpenAI Agents SDK: Human-in-the-Loop](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/) — HITL implementation patterns
- [Red Hat: Token Rate Limiting Policy](https://developers.redhat.com/articles/2026/02/18/manage-ai-resource-use-tokenratelimitpolicy) — per-tenant token budget patterns
- [publint rules](https://publint.dev/rules) — npm publish validation
- [Riza isolated-vm comparison](https://riza.io/compare/isolated-vm-alternative) — isolated-vm maintenance mode caveat (vendor source)

### Tertiary (LOW confidence)
- Hono framework version recommendation — based on ecosystem knowledge, official docs not directly verified for this writeup; validate before adoption

---
*Research completed: 2026-02-21*
*Ready for roadmap: yes*

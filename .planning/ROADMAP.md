# Roadmap: F8 Synapse Engine

## Overview

The engine has a strong existing foundation — 22 node types, multi-provider AI fallback, checkpoint/resume, and 5 persistence backends — but is not yet publishable. This milestone hardens the core (security vulnerabilities, reliability bugs, test coverage), establishes public discoverability (documentation, npm publish), then extends into the MCP and A2A ecosystems that make f8synapse uniquely competitive. Five phases, ordered so each gate is meaningful: you cannot publish safely until Phase 1 and 2 are complete; you cannot be ecosystem-competitive until Phase 3 and 4 are complete; you cannot call it production-grade until Phase 5 is complete.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Security Hardening + Reliability** - Fix all pre-publish blockers: RCE, race condition, secret leakage, schema cleanup, observability wiring
- [x] **Phase 2: Test Coverage + Documentation** - Establish 30%+ test coverage floor and ship all documentation required for first public npm presence (completed 2026-02-21)
- [ ] **Phase 3: MCP Integration** - Ship `@f8synapse/nodes-mcp` with McpToolNode and MCP Server adapter — 1,000+ integrations, first-mover advantage
- [ ] **Phase 4: A2A Agent Interoperability** - Implement A2A protocol server and client node — engine becomes a first-class multi-agent citizen
- [ ] **Phase 5: DX, Ecosystem + Publish** - Fluent SDK, OpenTelemetry export, triggers, PostgreSQL adapter, concurrency limits, first npm publish
- [ ] **Phase 6: Security + Reliability Gap Closure** - SSRF/allowlist hardening for MCP/A2A clients, wire rate limit enforcement into AI nodes
- [x] **Phase 7: Documentation Gap Closure** - Fix README example, complete node reference, document builder/OTel/triggers (completed 2026-02-22)

## Phase Details

### Phase 1: Security Hardening + Reliability
**Goal**: The engine executes workflows safely — no RCE, no cross-tenant secret leakage, no state corruption under parallel load, no stale V1 schema confusion
**Depends on**: Nothing (first phase)
**Requirements**: SEC-01, SEC-02, SEC-03, SEC-04, SEC-05, REL-01, REL-02, REL-03, OBS-01, OBS-03, SCH-01, SCH-02, SCH-03, SCH-04, SCH-05
**Success Criteria** (what must be TRUE):
  1. A workflow that uses AgentNode with a malicious tool implementation attempting `process.env` access is blocked by the isolated-vm sandbox — not by convention
  2. A developer embedding the engine in a multi-tenant SaaS application can create Tenant A and Tenant B with different secrets and verify Tenant A cannot read Tenant B's secrets under any code path, including EnvSecretsAdapter
  3. Fifty concurrent parallel workflow nodes complete without any execution state corruption — `last_result` values from each branch remain isolated and merge correctly
  4. A V1 workflow JSON fed to the engine produces a clear migration error with a conversion path rather than silent wrong behavior
  5. ESLint runs on every `pnpm build` across all packages and fails the build if `new Function()`, `eval`, or `Math.random()` for IDs appear anywhere in source
**Plans:** 5 plans in 2 waves

Plans:
- [ ] 01-01-PLAN.md — Sandbox AgentNode RCE (isolated-vm), replace Math.random UUID with crypto.randomUUID, remove hardcoded NEXT_PUBLIC_APP_URL [Wave 1]
- [ ] 01-02-PLAN.md — Immutable snapshot pattern for DAG parallel execution, real ParallelNode, fix resumeFromCheckpoint status [Wave 1]
- [ ] 01-03-PLAN.md — EnvSecretsAdapter tenant isolation, comprehensive SSRF protection for HttpRequestNode [Wave 1]
- [ ] 01-04-PLAN.md — Drop V1 schema with migration utility, fix public API any types, fix ioredis/sqlite3 peer deps, lazy-load persistence adapters [Wave 2]
- [ ] 01-05-PLAN.md — Wire ObservabilityManager into ExecutionOrchestrator hooks, configure ESLint v10 with security rules [Wave 2]

### Phase 2: Test Coverage + Documentation
**Goal**: The engine is verifiably correct (30%+ coverage, Phase 1 security fixes have regression tests) and discoverable by developers who have never heard of it (complete documentation set)
**Depends on**: Phase 1
**Requirements**: OBS-04, OBS-05, DOC-01, DOC-02, DOC-03, DOC-04, DOC-05, DOC-06, DX-02, DX-03
**Success Criteria** (what must be TRUE):
  1. Running `pnpm test --coverage` in the engine package shows coverage at or above 30%, and CI fails the build if it drops below that threshold
  2. A developer who has never seen f8synapse before can follow the Getting Started guide, install the package, run a first workflow, and get output within 15 minutes
  3. A developer looking for how to configure multi-tenant secrets can find the answer in the Multi-Tenant Setup guide without reading source code
  4. WorkflowValidator catches circular dependency references and returns a structured error identifying the cycle before execution begins
  5. When a developer attempts to use `adapter-redis` without installing it, the error message says exactly which package to install rather than throwing a generic import error
**Plans:** 6/6 plans complete

Plans:
- [ ] 02-01-PLAN.md — Vitest v4 upgrade, security regression tests (AgentNode isolation, tenant secrets, DAG stress, checkpoint/resume) [Wave 1]
- [ ] 02-02-PLAN.md — Core engine tests (WorkflowEngine, StorageManager, MemoryExecutionStore, ConditionalNode, HttpRequestNode) to reach 30%+ coverage [Wave 2]
- [ ] 02-03-PLAN.md — Coverage thresholds in CI, publint checks, pnpm pack --dry-run verification [Wave 3]
- [ ] 02-04-PLAN.md — WorkflowValidator TDD (circular dependency detection, variable flow validation, security constraints, DX-03 error messages) [Wave 1]
- [ ] 02-05-PLAN.md — README, Getting Started guide, Node Reference, Multi-Tenant Setup guide, AI Provider Configuration guide [Wave 1]
- [ ] 02-06-PLAN.md — 7 example workflows (hello world, HTTP, AI, conditional, multi-agent, parallel, checkpoint/resume) [Wave 2]

### Phase 3: MCP Integration
**Goal**: Developers can call any MCP-compatible tool server from a workflow step and expose their f8synapse workflows as MCP tools for Claude Desktop, Cursor, or any MCP client
**Depends on**: Phase 2
**Requirements**: MCP-01, MCP-02, MCP-03, MCP-04, MCP-05, MCP-06
**Success Criteria** (what must be TRUE):
  1. A developer can add an McpToolNode to a workflow, point it at a running filesystem MCP server, and execute a file-read tool — the result flows into the next workflow node as a normal output
  2. Two tenants connecting to the same MCP server each maintain their own connection pool — closing one tenant's MCP client does not affect the other tenant's active connections
  3. A workflow that calls tools from two different MCP servers never produces a naming conflict — tool names are always prefixed `{serverName}__{toolName}`
  4. A developer can run the MCP Server adapter and connect Claude Desktop to it — Claude Desktop sees the engine's workflows listed as callable tools
  5. Installing `@f8synapse/nodes-mcp` is optional — applications that don't use MCP do not have `@modelcontextprotocol/sdk` in their dependency tree
**Plans:** 3 plans in 2 waves

Plans:
- [ ] 03-01-PLAN.md — Scaffold @f8synapse/nodes-mcp package, McpClientManager per-tenant pool, IMcpClientManager interface on TenantContext [Wave 1]
- [ ] 03-02-PLAN.md — McpToolNode implementation, tool name prefixing, unit tests for McpToolNode and McpClientManager [Wave 2]
- [ ] 03-03-PLAN.md — MCP Server adapter (startMcpServer), stderr-only logging, unit tests for McpServerAdapter [Wave 2]

### Phase 4: A2A Agent Interoperability
**Goal**: The engine can receive inbound A2A tasks from external agents and delegate workflow steps to remote A2A-compatible agents — it is a first-class participant in multi-agent ecosystems
**Depends on**: Phase 3
**Requirements**: A2A-01, A2A-02, A2A-03, A2A-04, A2A-05, A2A-06
**Success Criteria** (what must be TRUE):
  1. An external A2A-compatible agent (e.g., Claude with A2A support) can discover the engine's capabilities by fetching `/.well-known/agent.json` and see a valid, signed Agent Card
  2. A developer can submit an A2A task to the engine's TaskManager endpoint, check its status, and receive the completed result — and this state survives a server restart because it is stored via StorageManager
  3. A workflow node can delegate a sub-task to a remote A2A agent and receive the response as node output, enabling multi-agent orchestration without manual HTTP wiring
  4. A malformed or prompt-injection-containing A2A task input is rejected at the Zod validation boundary before any workflow execution begins
  5. Agent Card responses include a cryptographic signature that recipients can verify — spoofed cards fail signature validation
**Plans:** 3 plans in 2 waves

Plans:
- [ ] 04-01-PLAN.md — Scaffold @f8synapse/nodes-a2a, IA2AClientManager on TenantContext, StorageManagerTaskStore adapter, WorkflowAgentExecutor with Zod validation [Wave 1]
- [ ] 04-02-PLAN.md — A2AServer (Agent Card + JSON-RPC + REST endpoints), A2AAgentNode outbound delegation, A2AClientManager pool, registerA2ANodes [Wave 2]
- [ ] 04-03-PLAN.md — AgentCardSigner with jose JWS signing + JCS canonicalization, sign/verify round-trip [Wave 2]

### Phase 5: DX, Ecosystem + Publish
**Goal**: f8synapse 0.1.0 is published to npm, passes all publish validation, and ships the DX and ecosystem features (fluent builder, OTel, triggers, PostgreSQL, concurrency limits) that make it competitive with Inngest and Trigger.dev
**Depends on**: Phase 4
**Requirements**: REL-04, REL-05, OBS-02, DX-01, DX-04, DX-05, TRG-01, TRG-02, TRG-03, TRG-04, PER-01, PER-02, PER-03
**Success Criteria** (what must be TRUE):
  1. A developer can construct a multi-step AI workflow entirely in TypeScript using the fluent builder API without writing raw JSON — `workflow().node(...).then(...)` — and execute it against the engine
  2. A developer embedding the engine can configure an OTLP endpoint and see execution spans appear in Datadog, Grafana, or Honeycomb with node-level timing
  3. A cron trigger fires a workflow on schedule, and a webhook trigger fires a workflow when an external HTTP POST arrives — both work without any custom polling code
  4. A multi-tenant deployment where one tenant submits 1,000 concurrent workflow executions does not starve other tenants — per-tenant concurrency limits are enforced
  5. `pnpm publish` succeeds for all six packages with zero publint errors, zero `workspace:*` strings in tarballs, and packages install cleanly in a fresh Node.js v22 project
**Plans:** 7 plans in 2 waves

Plans:
- [ ] 05-01-PLAN.md — Per-tenant concurrency limits (REL-04) and rate limiting enforcement (REL-05) [Wave 1]
- [ ] 05-02-PLAN.md — OpenTelemetry OTLP export — wire TracingManager to @opentelemetry/sdk-node with AI semantic conventions [Wave 1]
- [ ] 05-03-PLAN.md — TypeScript fluent builder API in @f8synapse/sdk (workflow().node(...).then(...) serializes to V2 JSON) [Wave 1]
- [ ] 05-04-PLAN.md — Cron/scheduled triggers (IScheduler + node-cron), webhook/event triggers (HTTP endpoint to IEventBus) [Wave 1]
- [ ] 05-05-PLAN.md — WaitForApprovalNode (human-in-the-loop, checkpoint/resume infrastructure), ensure Convex and Memory adapters are production-ready [Wave 1]
- [ ] 05-06-PLAN.md — PostgreSQL adapter (@f8synapse/adapter-postgres) implementing IExecutionStore and ISecretsAdapter [Wave 1]
- [ ] 05-07-PLAN.md — First npm publish (0.1.0) — publint checks, pnpm pack verification, publish all nine packages [Wave 2]

### Phase 6: Security + Reliability Gap Closure
**Goal**: Close audit-identified security integration gaps (SSRF/allowlist for MCP and A2A clients) and wire rate limiting enforcement into AI nodes — the engine's security posture is consistent across all subsystems, not just HttpRequestNode
**Depends on**: Phase 5
**Requirements**: REL-05, SEC-04 (integration), A2A-03 (integration)
**Gap Closure:** Closes gaps from v1.0 audit
**Success Criteria** (what must be TRUE):
  1. `A2AClientManager.getClient(baseUrl)` rejects private/internal IP addresses via `validateURL()` before any HTTP request — a workflow node targeting `http://169.254.169.254` is blocked
  2. `McpClientManager` validates subprocess commands against an allowlist — arbitrary command execution via MCP server config is not possible
  3. `LlmNode`, `AgentNode`, and `AiCompletionNode` all call `RateLimitManager.checkLimit()` before making provider calls — exceeding `aiRequestsPerMinute` returns a rate limit error, not a silent pass
**Plans:** 3 plans in 1 wave

Plans:
- [x] 06-01-PLAN.md — A2AClientManager SSRF protection (validateURL before cache check) [Wave 1]
- [x] 06-02-PLAN.md — McpClientManager subprocess command allowlist [Wave 1]
- [x] 06-03-PLAN.md — Rate limit enforcement in LlmNode, AgentNode, AiCompletionNode [Wave 1]

### Phase 7: Documentation Gap Closure
**Goal**: All documentation reflects the final state of the engine after all 7 phases — README example runs without errors, node reference covers all 25 node types, and Phase 5 features (builder, OTel, triggers) are discoverable through docs and examples
**Depends on**: Phase 6
**Requirements**: DOC-01, DOC-03, DX-01, OBS-02 (discoverability), TRG-01 (discoverability), TRG-02 (discoverability)
**Gap Closure:** Closes gaps from v1.0 audit
**Success Criteria** (what must be TRUE):
  1. A developer copies the README Quick Example, runs it, and gets output — no import errors (`MemoryExecutionStore` and `createConfiguredNodeRegistry` are the correct exports)
  2. `docs/node-reference.md` documents all 25 node types including `mcp_tool`, `a2a_agent`, and `wait_for_approval` with config schema and example JSON
  3. A developer searching for "fluent builder" or "workflow builder" in docs finds usage examples and API reference for `workflow().node(...).then(...)`
  4. A developer searching for "OpenTelemetry" or "tracing" in docs finds setup instructions for `initializeOtlpTracing()` with OTLP endpoint configuration
  5. `NodeCronScheduler` and `WebhookTriggerServer` are documented with setup examples
**Plans:** 3 plans in 1 wave

Plans:
- [x] 07-01-PLAN.md — Fix README.md and getting-started.md wrong imports, update packages table and counts [Wave 1]
- [x] 07-02-PLAN.md — Add 3 missing node types (mcp_tool, a2a_agent, wait_for_approval) to node-reference.md [Wave 1]
- [x] 07-03-PLAN.md — Create advanced-features.md (builder, OTel, triggers) + example files 08-09 [Wave 1]

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Security Hardening + Reliability | 5/5 | Complete | 2026-02-21 |
| 2. Test Coverage + Documentation | 6/6 | Complete | 2026-02-21 |
| 3. MCP Integration | 3/3 | Complete | 2026-02-22 |
| 4. A2A Agent Interoperability | 3/3 | Complete | 2026-02-22 |
| 5. DX, Ecosystem + Publish | 7/7 | Complete | 2026-02-22 |
| 6. Security + Reliability Gap Closure | 3/3 | Complete | 2026-02-22 |
| 7. Documentation Gap Closure | 3/3 | Complete | 2026-02-22 |

# Requirements: F8 Synapse Engine

**Defined:** 2026-02-21
**Core Value:** Developers can embed production-grade AI workflow orchestration into their TypeScript applications with a single `npm install`

## v1 Requirements

Requirements for production-ready release. Each maps to roadmap phases.

### Security

- [ ] **SEC-01**: AgentNode executes tool implementations via `isolated-vm` sandbox, not `new Function()`
- [ ] **SEC-02**: All execution IDs and workflow IDs use `crypto.randomUUID()` instead of `Math.random()`
- [ ] **SEC-03**: EnvSecretsAdapter scopes secrets by tenant ID prefix, preventing cross-tenant leakage
- [ ] **SEC-04**: HttpRequestNode validates URLs against SSRF protection utilities from `security.ts`
- [ ] **SEC-05**: Hardcoded `NEXT_PUBLIC_APP_URL` removed from AgentNode production code

### Reliability

- [ ] **REL-01**: DAG parallel execution uses immutable snapshot pattern — each parallel branch receives a deep copy of execution state and merges deltas after completion
- [ ] **REL-02**: `resumeFromCheckpoint` correctly handles `completed_with_errors` status instead of unconditionally setting `completed`
- [ ] **REL-03**: ParallelNode is a real implementation with proper synchronization, not a stub
- [ ] **REL-04**: Per-tenant concurrency limits prevent one tenant's workflows from starving others
- [ ] **REL-05**: Rate limiting enforced on TenantContext (fields exist but nothing enforces them)

### Observability

- [ ] **OBS-01**: ObservabilityManager is wired into ExecutionOrchestrator via `beforeNode`/`afterNode` hooks
- [ ] **OBS-02**: Engine exports OpenTelemetry OTLP-compatible spans for Datadog/Grafana/Honeycomb
- [ ] **OBS-03**: ESLint v10 configured with `typescript-eslint`, `eslint-plugin-security`, `no-eval`, `no-new-func` rules
- [ ] **OBS-04**: Test coverage exceeds 30% for engine package with Vitest v4
- [ ] **OBS-05**: Coverage thresholds enforced in CI — builds fail below threshold

### Schema

- [ ] **SCH-01**: V1 workflow schema removed entirely — V2 is the only supported format
- [ ] **SCH-02**: Migration utility converts V1 workflows to V2 with clear error messages
- [ ] **SCH-03**: `any` types replaced with proper generics in public API (`getStorageStats`, `getExecutionAuditTrail`, `TenantContext`)
- [ ] **SCH-04**: `ioredis` and `sqlite3` declared as `peerDependencies` with `optional: true` metadata
- [ ] **SCH-05**: Persistence implementations (Redis, SQLite, File) extracted from engine into separate adapter packages

### MCP

- [ ] **MCP-01**: McpToolNode calls any MCP server tool as a workflow step via `@modelcontextprotocol/sdk`
- [ ] **MCP-02**: McpClientManager in TenantContext provides per-tenant lazy-connect MCP client pool
- [ ] **MCP-03**: MCP tool names prefixed `{serverName}__{toolName}` to prevent namespace collisions
- [ ] **MCP-04**: MCP Server adapter exposes engine workflows as MCP tools for Claude Desktop/Cursor embedding
- [ ] **MCP-05**: MCP server package enforces all logging to stderr (no stdout contamination of JSON-RPC stream)
- [ ] **MCP-06**: `@f8synapse/nodes-mcp` is a separate package — MCP SDK not bundled into engine core

### A2A

- [ ] **A2A-01**: Engine publishes A2A Agent Card at `/.well-known/agent.json` per tenant
- [ ] **A2A-02**: A2A TaskManager handles inbound task lifecycle (send, get, cancel, streaming)
- [ ] **A2A-03**: A2AAgentNode delegates workflow steps to remote A2A-compatible agents
- [ ] **A2A-04**: A2A task state stored durably via StorageManager (survives server restarts)
- [ ] **A2A-05**: A2A Agent Cards signed to prevent spoofing
- [ ] **A2A-06**: All A2A task inputs validated with Zod schemas to prevent prompt injection

### Documentation

- [ ] **DOC-01**: Root README with what it is, install, 10-line example, architecture diagram
- [ ] **DOC-02**: Getting Started guide — install, create engine, run first workflow (15 minutes)
- [ ] **DOC-03**: Node Reference docs for all node types with config schema and example workflow JSON
- [ ] **DOC-04**: Multi-Tenant Setup guide — tenant isolation, per-tenant secrets, scoped engines
- [ ] **DOC-05**: AI Provider Configuration guide — OpenAI/Anthropic/Gemini setup with fallback examples
- [ ] **DOC-06**: 5-10 example workflows (hello world, HTTP integration, AI generation, conditional routing, multi-agent)

### Developer Experience

- [ ] **DX-01**: TypeScript fluent builder API in `@f8synapse/sdk` — `workflow().node(...).then(...)` serializes to V2 JSON
- [ ] **DX-02**: WorkflowValidator detects circular dependencies, validates variable flow, enforces security constraints
- [ ] **DX-03**: Proper error messages when optional adapter packages are missing (e.g., "Install @f8synapse/adapter-redis")
- [ ] **DX-04**: First npm publish (0.1.0) passes `publint` checks across all packages
- [ ] **DX-05**: `pnpm pack --dry-run` verified — no `workspace:*` protocol strings escape into tarballs

### Triggers & Flow Control

- [ ] **TRG-01**: Cron/scheduled triggers via IScheduler implementation with node-cron
- [ ] **TRG-02**: Webhook/event triggers — HTTP endpoint maps external events to workflow execution
- [ ] **TRG-03**: Human-in-the-loop WaitForApprovalNode — suspends execution, emits approval token, resumes on callback
- [ ] **TRG-04**: WaitForApprovalNode uses existing checkpoint/resume infrastructure

### Persistence

- [ ] **PER-01**: PostgreSQL adapter (`@f8synapse/adapter-postgres`) implements IExecutionStore and ISecretsAdapter
- [ ] **PER-02**: Convex adapter remains first-class with full feature parity
- [ ] **PER-03**: Memory adapter is production-ready as secondary option

## v2 Requirements

Deferred to future release. Tracked but not in current roadmap.

### Token Management

- **TOK-01**: Per-tenant AI token budget with hard limits and soft alerts at 80%
- **TOK-02**: Token usage tracking per tenant per workflow in persistence layer
- **TOK-03**: `getTenantTokenUsage(tenantId, period)` API on engine

### Advanced Features

- **ADV-01**: Execution replay / time-travel debugging from stored input snapshots
- **ADV-02**: Streaming SSE events per execution (node.started, node.completed, workflow.completed)
- **ADV-03**: Per-node input/output type contracts via NodeConfigMap declaration merging for all node types
- **ADV-04**: Typed audit trail API with queryable `getAuditTrail(tenantId, { workflowId?, since?, limit? })`

## Out of Scope

| Feature | Reason |
|---------|--------|
| Visual drag-and-drop workflow builder | n8n owns this with $240M and 162K stars; our advantage is code-first DX |
| Managed cloud hosting (f8synapse Cloud) | Premature — need OSS adoption before building SaaS infrastructure |
| 350+ pre-built integrations | MCP gives us 1,000+ without building them; maintenance treadmill for bootstrapped project |
| Python SDK / multi-language support | TypeScript-native is the differentiator; Python has LangGraph/CrewAI/AutoGen |
| GUI monitoring dashboard | Export OTel spans; let devs use Grafana/Datadog/Honeycomb |
| LLM fine-tuning / model training | Entirely different domain; confuses product positioning |
| Built-in webhook relay/proxy | Solved by ngrok/localtunnel; document it instead |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| SEC-01 | Phase 1 | Pending |
| SEC-02 | Phase 1 | Pending |
| SEC-03 | Phase 1 | Pending |
| SEC-04 | Phase 1 | Pending |
| SEC-05 | Phase 1 | Pending |
| REL-01 | Phase 1 | Pending |
| REL-02 | Phase 1 | Pending |
| REL-03 | Phase 1 | Pending |
| OBS-01 | Phase 1 | Pending |
| OBS-03 | Phase 1 | Pending |
| SCH-01 | Phase 1 | Pending |
| SCH-02 | Phase 1 | Pending |
| SCH-03 | Phase 1 | Pending |
| SCH-04 | Phase 1 | Pending |
| SCH-05 | Phase 1 | Pending |
| OBS-04 | Phase 2 | Pending |
| OBS-05 | Phase 2 | Pending |
| DOC-01 | Phase 7 | Pending |
| DOC-02 | Phase 2 | Pending |
| DOC-03 | Phase 7 | Pending |
| DOC-04 | Phase 2 | Pending |
| DOC-05 | Phase 2 | Pending |
| DOC-06 | Phase 2 | Pending |
| DX-02 | Phase 2 | Pending |
| DX-03 | Phase 2 | Pending |
| MCP-01 | Phase 3 | Pending |
| MCP-02 | Phase 3 | Pending |
| MCP-03 | Phase 3 | Pending |
| MCP-04 | Phase 3 | Pending |
| MCP-05 | Phase 3 | Pending |
| MCP-06 | Phase 3 | Pending |
| A2A-01 | Phase 4 | Pending |
| A2A-02 | Phase 4 | Pending |
| A2A-03 | Phase 4 | Pending |
| A2A-04 | Phase 4 | Pending |
| A2A-05 | Phase 4 | Pending |
| A2A-06 | Phase 4 | Pending |
| REL-04 | Phase 5 | Pending |
| REL-05 | Phase 6 | Pending |
| OBS-02 | Phase 5 | Pending |
| DX-01 | Phase 7 | Pending |
| DX-04 | Phase 5 | Pending |
| DX-05 | Phase 5 | Pending |
| TRG-01 | Phase 5 | Pending |
| TRG-02 | Phase 5 | Pending |
| TRG-03 | Phase 5 | Pending |
| TRG-04 | Phase 5 | Pending |
| PER-01 | Phase 5 | Pending |
| PER-02 | Phase 5 | Pending |
| PER-03 | Phase 5 | Pending |

**Coverage:**
- v1 requirements: 50 total
- Mapped to phases: 50
- Unmapped: 0

---
*Requirements defined: 2026-02-21*
*Last updated: 2026-02-22 after gap closure phases added — DOC-01, DOC-03 → Phase 7; REL-05 → Phase 6; DX-01 → Phase 7*

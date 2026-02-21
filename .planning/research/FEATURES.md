# Feature Research

**Domain:** TypeScript AI Workflow Engine (embeddable npm, multi-tenant, AI-native)
**Researched:** 2026-02-21
**Confidence:** MEDIUM-HIGH (competitor features verified via official docs; MCP/A2A from official specs; engine internals from source read)

---

## Context: What Already Exists

The engine ships with a strong foundation. Feature research treats these as **already done** and does not re-list them:

- 22 node types (17 core + 5 AI): HTTP, Conditional, Loop, Switch, Parallel, Code (sandboxed), SubWorkflow, Queue, AI Completion, LLM, LangChain, Agent, VectorSearch
- Multi-provider AI with automatic fallback (OpenAI, Anthropic, Gemini, OpenRouter)
- Multi-tenant isolation (per-tenant engine factory, scoped secrets)
- Checkpoint / resume from checkpoint
- Circuit breakers + retry with exponential backoff + jitter
- Plugin registry (NodeRegistry) for third-party node packages
- JSON workflow schema (V1 + V2)
- 5 persistence backends: Memory, File, SQLite, Redis, Convex
- ObservabilityManager scaffolding (metrics, health, tracing — NOT yet wired into execution path)
- IEventBus, IScheduler, IAuthProvider, IWorkflowStore interfaces (defined but not fully implemented)

**The milestone is hardening + extending this foundation.**

---

## Feature Landscape

### Table Stakes (Users Expect These)

Features that SaaS builders and AI developers assume exist. Missing = product feels incomplete or unsafe to embed.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| **Security: AgentNode RCE fix** | Any `new Function()` in a multi-tenant engine is a showstopper. One disclosure ends credibility. | LOW | Fix: route through `isolated-vm` like CodeNode, or disallow dynamic implementations. Non-negotiable before any public use. |
| **Security: `crypto.randomUUID()` for IDs** | `Math.random()` UUIDs are collision-prone. Incorrect in any persistence context. | LOW | One-line fix in `utils/uuid.ts`. |
| **Security: `EnvSecretsAdapter` tenant cross-contamination fix** | Multi-tenant promise is broken if env secrets leak across tenants. | LOW | Scope env secrets by tenantId prefix or remove env adapter entirely for multi-tenant use. |
| **Security: SSRF protection wired into HttpRequestNode** | A SaaS engine that can make arbitrary HTTP calls from user-defined workflows is an SSRF vector. | MEDIUM | `security.ts` has validation utilities; `HttpRequestNode` does not use them. Wire them up. |
| **Observability wired into execution path** | Observability exists as scaffolding but is NOT called during node/workflow execution. Developers need execution traces to debug. | MEDIUM | Connect `ObservabilityManager` hooks into `ExecutionOrchestrator` and `WorkflowEngine`. The code exists; the wiring does not. |
| **OpenTelemetry export** | In 2026, OTel is the de facto standard for distributed tracing. Competitors (Inngest, Trigger.dev) support it. Developers expect OTLP-compatible export for Datadog, Grafana, Honeycomb. | MEDIUM | Extend `TracingManager` to emit OTLP spans. Use `@opentelemetry/sdk-node`. Source: [OpenTelemetry 2026 article](https://opentelemetry.io/). |
| **DAG parallel execution race condition fix** | `Promise.all` mutates shared `execution.results` / `execution.variables` with no synchronization. Under load this corrupts state. | MEDIUM | Use merge-after-completion pattern: each parallel branch writes to a local copy, merge on join. |
| **`resumeFromCheckpoint` status bug fix** | Unconditionally sets `status = 'completed'` after resume, ignoring `completed_with_errors`. State machine is wrong. | LOW | Fix the status check in `WorkflowEngine.ts` line 620. |
| **Test coverage: engine core to >30%** | Any library publishing to npm with <10% test coverage signals abandonment risk to adopters. Four test files for 102 source files is D-grade. | HIGH | Priority: WorkflowEngine, StorageManager, HttpRequestNode, CodeNode security, ConditionalNode. |
| **README + getting-started docs** | First thing every developer sees. No README = no adoption. Competitors (Inngest, Trigger.dev) have full documentation sites. | MEDIUM | One-page README: what it is, install, 10-line example, architecture diagram. Then dedicated Getting Started guide. |
| **Node reference documentation** | Developers need to know what each of 22 node types does, what config it accepts, and see an example. Undocumented nodes will not be used. | HIGH | Per-node docs: purpose, config schema, example workflow JSON, output shape. |
| **TypeScript types: remove `any` from public API** | Strict TypeScript projects will reject a dependency with `any` at the data boundary. `TenantContext.convexClient?: any`, `getStorageStats(): Promise<any>` are red flags. | MEDIUM | Add proper generic types for storage stats, audit trail, execution variables, tenant context extensions. |
| **Proper peer deps / optional deps declaration** | `ioredis` and `sqlite3` are marked external but not listed as optional/peer deps. Silent runtime errors on install break developer trust immediately. | LOW | Add `optionalDependencies` or `peerDependencies` with `peerDependenciesMeta.optional: true`. |
| **Single workflow schema format** | V1 + V2 schema normalization adds complexity with no user benefit. Multiple formats fragment documentation. | LOW | Pick V2, add a migration util, deprecate V1 with a clear error message. |
| **Concurrency and throttle controls** | Inngest's core value proposition is flow control: concurrency limits, throttling, debouncing, rate limiting. SaaS builders need to prevent one tenant's runaway workflow from starving others. | MEDIUM | Per-tenant concurrency cap (max simultaneous executions). Per-workflow throttle (max runs/min). |
| **Webhook / event trigger support** | Developers expect workflows to start from external events (HTTP POST, queue message). `IEventBus` interface exists but has no HTTP webhook implementation. | MEDIUM | HTTP webhook receiver that maps to workflow triggers. Can use existing `QueueConsumeNode` pattern. |
| **Cron / scheduled triggers** | `IScheduler` interface exists but is not implemented. Developers expect `cron: "0 * * * *"` to just work. | MEDIUM | Implement `IScheduler` with node-cron or similar. Store schedules in persistence layer. |

---

### Differentiators (Competitive Advantage)

Features that set f8synapse-engine apart. Not universally expected by the market yet, but high-value for the target audiences.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **MCP Tool Node (`McpToolNode`)** | MCP (Model Context Protocol) has 1,000+ community servers covering Google Drive, Slack, GitHub, databases, and more. An `McpToolNode` gives the engine instant access to thousands of integrations without building them. 8M+ MCP downloads. This is the single highest-leverage feature addition. | HIGH | Use `@modelcontextprotocol/sdk` (official TypeScript SDK, v1.x stable, v2 expected Q1 2026). The node wraps an MCP client, connects to a server by URL/transport, and exposes MCP tools as workflow steps. Source: [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk). |
| **A2A Agent Card publisher** | A2A (Agent2Agent protocol, Google/Linux Foundation) enables agents built on f8synapse to be discovered and called by other AI systems. Publishing an Agent Card makes the engine a first-class citizen in multi-agent ecosystems. Adopted by 50+ vendors as of 2026. | HIGH | Expose a `/.well-known/agent.json` Agent Card endpoint per tenant. Implement A2A task lifecycle (send message, get task, cancel task, streaming). Source: [A2A Protocol Spec](https://a2a-protocol.org/latest/specification/). |
| **A2A Agent Caller Node** | Call any A2A-compatible agent as a workflow step. Enables multi-agent orchestration where f8synapse coordinates specialist agents (e.g., a research agent, a code agent, a review agent). | HIGH | Node takes Agent Card URL, task description, and handles A2A task lifecycle including streaming and `input-required` states. Depends on A2A Agent Card publisher (server-side) being implemented first. |
| **Human-in-the-loop (`WaitForApprovalNode`)** | AI agents that can pause for human review before taking consequential actions are now table stakes for enterprise adoption. LangGraph, OpenAI Agents SDK, and Microsoft Agent Framework all support HITL. f8synapse has `WaitNode` (time-based) but no approval gate. | MEDIUM | New node type: suspend execution, emit event with approval token, resume when token is POSTed to a callback URL. Checkpoint/resume infrastructure already exists. Source: [OpenAI Agents HITL](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/). |
| **Per-tenant AI token budget + cost controls** | SaaS builders need to charge their users for AI usage and prevent runaway spend. In 2026, per-tenant token budgets with hard limits and soft alerts are expected by SaaS platforms. No competitor in the embeddable space has this built in. | HIGH | Track token usage per tenant per workflow in persistence. Emit alerts at 80% budget. Hard stop at 100% with a descriptive error. Expose `getTenantTokenUsage(tenantId, period)` on the engine API. Source: [Token Rate Limiting](https://developers.redhat.com/articles/2026/02/18/manage-ai-resource-use-tokenratelimitpolicy). |
| **Workflow-as-code builder (TypeScript fluent API)** | JSON workflows are great for AI generation and storage but painful to write by hand. A fluent TypeScript builder (`workflow().node(...).then(...)`) would dramatically improve DX for developers authoring workflows in code. Trigger.dev's DX is their primary differentiator over Temporal. | MEDIUM | Immutable builder that serializes to the V2 JSON schema. No runtime dependency — pure serialization. Lives in `@f8synapse/sdk`. |
| **Execution replay / time-travel debugging** | Developers debugging production workflow failures need to re-run a specific execution with the exact same inputs and checkpoint state. No embeddable competitor offers this. | HIGH | Store full input snapshot at execution start in the persistence layer. Add `replayExecution(executionId)` to the engine API. Depends on execution input snapshot storage being added. |
| **AI-generated workflow validation** | The engine targets SaaS builders letting their users generate workflows via AI. A `validateWorkflow(definition)` that returns human-readable errors (not just schema failures) is a differentiator. `WorkflowValidator` exists as a stub. | MEDIUM | Complete WorkflowValidator: check node references exist in registry, detect cycles, validate required config per node type using Zod schemas. Return structured errors with `nodeId`, `field`, `message`. |
| **Streaming execution events (SSE)** | Real-time visibility into what a running workflow is doing (which node is executing, what output it produced) is expected by agentic UIs. Inngest, Trigger.dev, and LangGraph all surface this. IEventBus exists but has no SSE delivery mechanism. | HIGH | SSE endpoint per execution: `GET /executions/:id/stream` emits `node.started`, `node.completed`, `node.failed`, `workflow.completed` events. Requires HTTP server integration (Express/Hono adapter). |
| **Adapter for PostgreSQL / PlanetScale** | Memory, SQLite, Redis, File, Convex are covered. PostgreSQL is the default production database for most SaaS builders (Supabase, Neon, Railway all use it). Missing it means embedding is blocked for the most common SaaS stack. | MEDIUM | New `@f8synapse/adapter-postgres` package using `pg` or `drizzle-orm`. Implement `IExecutionStore` and `ISecretsAdapter`. |
| **Per-node input/output type contracts** | TypeScript developers expect node configs to be fully typed end-to-end. Currently `Record<string, any>` is the de-facto type for node configs and variables. Declaration merging via `NodeConfigMap` exists but is not populated for any node type. | HIGH | Complete `NodeConfigMap` declaration merging for all 22 node types. Add Zod schemas for each. This enables autocomplete and type-checking when building workflows programmatically. |
| **Execution audit trail API** | SaaS platforms need to show their customers a history of what automated on their behalf. `getExecutionAuditTrail()` exists but returns `Promise<any[]>`. A typed, queryable audit trail API is a requirement for enterprise embedding. | MEDIUM | Define `AuditEntry` type. Expose `getAuditTrail(tenantId, { workflowId?, since?, limit? })` with proper typing. All persistence backends must implement it. |

---

### Anti-Features (Commonly Requested, Often Problematic)

Features that seem like obvious additions but would hurt the project.

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| **Visual drag-and-drop workflow builder** | Users who see n8n assume a UI is coming. "When is the visual builder?" will be asked. | n8n has $240M and 162K stars owning this space. Building a competing visual builder wastes months on a feature that is not a differentiator and is not the target audience (developers, not citizen automators). The engine's competitive advantage is code-first and embeddable. | Invest instead in the TypeScript fluent builder API and Workflow-as-code DX. If a visual UI is needed later, provide React component primitives that SaaS builders embed in their own UI (like Inngest's `@inngest/workflow-kit` approach). |
| **Managed cloud hosting service (f8synapse Cloud)** | Developers will ask for a hosted version. Revenue opportunity seems obvious. | Premature. Building a multi-tenant SaaS hosting service before establishing OSS adoption is a distraction. No developer installs a library from a company with no community or GitHub presence. Cloud requires infra, support, billing, compliance — all before product-market fit. | Focus on OSS adoption milestones first (100+ weekly downloads, 500+ GitHub stars). Revisit cloud at 6-month mark. |
| **350+ pre-built integrations (Zapier-style)** | The instinct to match n8n's 350+ integrations is understandable. | Building integrations is a maintenance treadmill. Each integration has auth flows, schema changes, rate limit handling, and bugs. For a bootstrapped project this will consume all engineering capacity. | Support MCP (1,000+ community servers) and let the ecosystem provide integrations. Build 10 most-requested integrations manually (Slack, GitHub, Postgres, Stripe, Twilio). |
| **Python SDK / multi-language support** | LangGraph and AutoGen are Python-dominant. Python developers will ask. | TypeScript-native is the competitive differentiator. Adding Python SDK means maintaining two SDKs, two sets of docs, two node type packages, and serving a market already dominated by LangGraph/CrewAI/AutoGen. | Own TypeScript. Let Python developers use Python tools. Position explicitly as "the Python has LangGraph, TypeScript has f8synapse." |
| **GUI-based workflow monitoring dashboard** | Developers want dashboards for production workflows. | Building a dashboard web app is a product in itself. Proprietary dashboards lock developers into your tooling and fragment observability. | Export OpenTelemetry spans (OTLP). Let developers use Grafana, Datadog, Honeycomb, or whatever they already have. Provide a read-model API that SaaS builders can use to build their own dashboard UI. |
| **LLM fine-tuning / model training integration** | AI-native branding makes this seem like a natural extension. | Model training is an entirely different domain (GPU clusters, dataset management, eval pipelines). It would confuse the product's positioning and attract the wrong developer audience. | Integrate with providers that offer fine-tuning via API (OpenAI fine-tuning endpoint). Expose this as a node type if demand justifies it, not as a platform capability. |
| **Built-in webhook relay / proxy service** | Developers want webhooks that work in local dev without ngrok. | A relay service requires running infrastructure. This is a solved problem with dedicated tools. | Document how to use localtunnel, ngrok, or Cloudflare Tunnel for local webhook testing. Link to it in the docs. |

---

## Feature Dependencies

```
Security fixes (RCE, UUID, SSRF)
    └──required before──> Any public npm publish
                              └──required before──> Community adoption
                                                        └──enables──> MCP Node (user feedback)

Observability wiring (existing scaffolding)
    └──required before──> OpenTelemetry export
                              └──enhances──> Streaming execution events (SSE)

Checkpoint / resume (already exists)
    └──enables──> Human-in-the-loop WaitForApprovalNode
    └──enables──> Execution replay / time-travel debugging

IEventBus interface (already exists)
    └──enables──> Streaming execution events (SSE)
    └──enables──> Webhook / event triggers
    └──enables──> Human-in-the-loop callback delivery

IScheduler interface (already exists)
    └──enables──> Cron / scheduled triggers

MCP Tool Node
    └──requires──> @modelcontextprotocol/sdk integration
    └──enhances──> A2A Agent Caller Node (MCP tools available to A2A agents)

A2A Agent Card publisher
    └──required before──> A2A Agent Caller Node (need to understand A2A lifecycle first)

Per-tenant AI token budget
    └──requires──> Token tracking in AI nodes (AiCompletionNode, LlmNode)
    └──requires──> Persistence layer budget storage

TypeScript fluent builder API
    └──requires──> Single workflow schema format (V2 only, V1 deprecated)
    └──enhances──> Per-node input/output type contracts (builder uses typed configs)

Per-node type contracts (NodeConfigMap completion)
    └──enables──> TypeScript fluent builder API (type-safe)
    └──enables──> AI-generated workflow validation (Zod schemas per node)

Test coverage >30%
    └──required before──> Execution replay (need to test state correctness)
    └──enables──> DAG parallel fix validation
```

### Dependency Notes

- **Security fixes require nothing** and block everything. Fix first.
- **Observability wiring requires existing scaffolding** (already there) — the blocker is connecting it to execution, not building it.
- **MCP Node is independent** once security is fixed — can ship before A2A.
- **A2A caller requires A2A publisher** — you need to understand the server-side before you can reliably implement the client-side.
- **Human-in-the-loop requires checkpoint/resume** (already exists) — the new work is the approval token mechanism and callback endpoint.
- **Per-tenant token budgets require AI node changes** — every `AiCompletionNode` and `LlmNode` execution must write token counts to the persistence layer.

---

## MVP Definition (Milestone Scope)

This milestone is hardening + extending an existing engine. "MVP" here means: **production-credible and competitively positioned.**

### Ship in This Milestone (Hardening Phase)

Must-fix before any public presence:

- [ ] **AgentNode RCE fix** — non-negotiable, one line of `new Function()` kills the project
- [ ] **`crypto.randomUUID()` replacement** — one-line fix with large correctness impact
- [ ] **EnvSecretsAdapter tenant isolation fix** — or remove env adapter from multi-tenant use
- [ ] **SSRF protection wired into HttpRequestNode** — connect existing `security.ts` utilities
- [ ] **DAG parallel execution race condition fix** — merge-after-completion pattern
- [ ] **`resumeFromCheckpoint` status bug fix** — correct the state machine
- [ ] **Observability wired into execution path** — connect existing ObservabilityManager to ExecutionOrchestrator
- [ ] **Test coverage to >30% for engine package** — focus on WorkflowEngine, StorageManager, critical nodes
- [ ] **Peer/optional deps declared correctly** — stop silent runtime errors on install
- [ ] **Single schema format (V2)** — deprecate V1 with migration util

### Add After Hardening (Extension Phase)

High-value, achievable with foundation solid:

- [ ] **MCP Tool Node** — highest-leverage new feature, unlocks 1,000+ integrations
- [ ] **Human-in-the-loop (WaitForApprovalNode)** — enterprise-grade AI safety
- [ ] **Cron / scheduled triggers** — implement `IScheduler`, most-requested missing primitive
- [ ] **TypeScript fluent builder API** — DX for developers writing workflows in code
- [ ] **OpenTelemetry export** — connect to existing tracing infrastructure
- [ ] **Per-tenant concurrency limits** — prevent tenant A from starving tenant B
- [ ] **Webhook / event triggers** — workflows starting from HTTP events
- [ ] **PostgreSQL adapter** — unlock most common SaaS persistence stack

### Future Consideration (Post-PMF)

Defer until clear user demand:

- [ ] **A2A Agent Card publisher + Caller Node** — spec is still maturing (no production stability claims yet); revisit at 6-month mark
- [ ] **Per-tenant AI token budgets** — high value but requires instrumentation across all AI nodes; tackle after token tracking metrics are stable
- [ ] **Execution replay / time-travel debugging** — high complexity; defer until test coverage is high enough to validate the feature itself
- [ ] **Streaming execution events (SSE)** — requires HTTP server adapter decision; defer until target deployment model is clearer
- [ ] **AI-generated workflow validation** — `WorkflowValidator` stub exists; complete it after node type contracts are stable

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| AgentNode RCE fix | HIGH | LOW | P1 |
| `crypto.randomUUID()` | HIGH | LOW | P1 |
| EnvSecretsAdapter tenant fix | HIGH | LOW | P1 |
| SSRF in HttpRequestNode | HIGH | LOW | P1 |
| DAG race condition fix | HIGH | MEDIUM | P1 |
| resumeFromCheckpoint status | MEDIUM | LOW | P1 |
| Observability wiring | HIGH | MEDIUM | P1 |
| Test coverage >30% | HIGH | HIGH | P1 |
| Peer/optional deps | MEDIUM | LOW | P1 |
| V1 schema deprecation | MEDIUM | LOW | P1 |
| MCP Tool Node | HIGH | HIGH | P1 |
| Human-in-the-loop node | HIGH | MEDIUM | P1 |
| Cron / scheduled triggers | HIGH | MEDIUM | P2 |
| TypeScript fluent builder API | HIGH | MEDIUM | P2 |
| OpenTelemetry export | HIGH | MEDIUM | P2 |
| Per-tenant concurrency limits | HIGH | MEDIUM | P2 |
| Webhook / event triggers | HIGH | MEDIUM | P2 |
| PostgreSQL adapter | HIGH | MEDIUM | P2 |
| Per-node type contracts | MEDIUM | HIGH | P2 |
| Audit trail API (typed) | MEDIUM | MEDIUM | P2 |
| A2A Agent Card + Caller | MEDIUM | HIGH | P3 |
| Per-tenant token budgets | HIGH | HIGH | P3 |
| Execution replay | HIGH | HIGH | P3 |
| Streaming SSE events | MEDIUM | HIGH | P3 |
| AI-generated workflow validation | MEDIUM | MEDIUM | P3 |

**Priority key:**
- P1: Must have for this milestone — blocks adoption or is a security risk
- P2: Should have — competitive positioning, high developer expectation
- P3: Nice to have — future differentiation, revisit after P1/P2

---

## Competitor Feature Analysis

| Feature | Inngest | Trigger.dev | LangGraph | Our Approach |
|---------|---------|-------------|-----------|--------------|
| Multi-provider AI fallback | None | None | Via LangChain | Built in (our differentiator) |
| MCP integration | None | None | None | `McpToolNode` (first-mover) |
| A2A protocol | None | None | None | Agent Card + Caller (first-mover) |
| Human-in-the-loop | None | None | `interrupt()` | `WaitForApprovalNode` |
| Multi-tenant isolation | None | None | None | First-class (our differentiator) |
| Embeddable npm | None | None | Yes (pip) | Yes (our differentiator) |
| Cron scheduling | Yes | Yes | No | `IScheduler` (implement it) |
| OpenTelemetry export | Yes | Yes | Yes | TracingManager (wire it) |
| Fluent builder API | Yes | Yes | Yes | SDK (build it) |
| Concurrency / throttle | Yes (core) | Yes (core) | No | Missing — build it |
| Webhook triggers | Yes | Yes | No | Missing — build it |
| Token budget controls | No | No | No | Differentiator — build it |
| Visual UI | No | No | No | Explicitly NOT building |
| Python support | No | No | Yes | Explicitly NOT building |

---

## Sources

- [Inngest User-Defined Workflows (official docs)](https://www.inngest.com/docs/guides/user-defined-workflows) — workflow kit API patterns, flow control features
- [Trigger.dev official site](https://trigger.dev) — queue/compute model, TypeScript DX positioning
- [A2A Protocol Specification (official)](https://a2a-protocol.org/latest/specification/) — Agent Card format, task lifecycle, streaming, auth requirements
- [MCP TypeScript SDK (official GitHub)](https://github.com/modelcontextprotocol/typescript-sdk) — MCP client/server implementation patterns
- [OpenTelemetry Dapr workflow observability](https://opentelemetry.io/blog/2026/dapr-workflow-observability/) — async workflow trace propagation patterns
- [OpenAI Agents SDK: Human-in-the-Loop](https://openai.github.io/openai-agents-js/guides/human-in-the-loop/) — HITL pause/resume implementation
- [Mastra AI framework](https://mastra.ai/) — TypeScript AI framework competitive reference
- [VoltAgent (open source TS AI agent)](https://voltagent.dev/) — TypeScript AI agent competitive reference
- [Red Hat: Token Rate Limiting Policy (2026)](https://developers.redhat.com/articles/2026/02/18/manage-ai-resource-use-tokenratelimitpolicy) — per-tenant token budget patterns
- [f8synapse competitive landscape analysis](../../../analysis/03-COMPETITIVE-LANDSCAPE.md) — competitor funding, features, positioning (source-of-truth document in repo)
- [f8synapse technical assessment](../../../analysis/04-TECHNICAL-ASSESSMENT.md) — existing codebase gap analysis (source-of-truth)

---

*Feature research for: TypeScript AI Workflow Engine (f8synapse-engine)*
*Researched: 2026-02-21*
*Confidence: MEDIUM-HIGH — competitor features verified via official docs and existing repo analysis; MCP/A2A from official specifications; engine internals from direct source code review*

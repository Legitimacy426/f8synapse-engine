# F8 Synapse Engine

## What This Is

A TypeScript-native, multi-tenant, AI-native workflow execution engine published as modular npm packages (`@f8synapse/engine`, `@f8synapse/nodes-core`, `@f8synapse/nodes-ai`, `@f8synapse/sdk`, `@f8synapse/adapter-convex`, `@f8synapse/adapter-memory`). It lets developers define workflows as JSON, execute them with built-in resilience (retries, circuit breakers, timeouts), and orchestrate AI services from multiple providers (OpenAI, Anthropic, Gemini, OpenRouter) with automatic fallback. Designed to be embedded directly into TypeScript applications as an npm package — not deployed as a separate platform.

## Core Value

Developers can embed production-grade AI workflow orchestration into their TypeScript applications with a single `npm install` — no infrastructure, no platform dependency, no vendor lock-in.

## Requirements

### Validated

<!-- Shipped and confirmed valuable. Inferred from existing codebase. -->

- ✓ Workflow engine executes JSON-defined workflows sequentially — existing
- ✓ 17 core node types (HTTP, conditional, loop, switch, code, data transform, template, queue, subworkflow, etc.) — existing
- ✓ 5 AI node types (AiCompletion, Llm, LangChain, Agent, VectorSearch) — existing
- ✓ Multi-provider AI support with OpenAI, Anthropic, Gemini, OpenRouter — existing
- ✓ Automatic AI provider fallback when primary fails — existing
- ✓ Multi-tenant isolation (per-tenant secrets, state, storage, config) — existing
- ✓ Pluggable persistence via IExecutionStore (Memory, Convex, Redis, SQLite, File) — existing
- ✓ Pluggable secrets via ISecretsAdapter (Memory, Env, Convex, Fallback) — existing
- ✓ Circuit breaker pattern for service protection — existing
- ✓ Retry with exponential backoff + jitter — existing
- ✓ Execution timeouts with graceful cleanup — existing
- ✓ Checkpoint/resume for long-running workflows — existing
- ✓ Plugin registry for custom node types — existing
- ✓ Sandboxed code execution via isolated-vm (CodeNode) — existing
- ✓ DAG-based parallel node execution — existing
- ✓ Monorepo with 6 publishable npm packages — existing
- ✓ Zod v4 runtime validation — existing
- ✓ Dual ESM/CJS builds with tsdown — existing

### Active

<!-- Current scope. Full overhaul to make the engine production-ready, secure, and ecosystem-complete. -->

- [ ] Fix RCE vulnerability in AgentNode (replace `new Function()` with sandboxed execution)
- [ ] Replace `Math.random()` UUID generation with `crypto.randomUUID()`
- [ ] Fix DAG race condition (concurrent mutation of shared execution state)
- [ ] Fix `resumeFromCheckpoint` status handling (ignores `completed_with_errors`)
- [ ] Implement real ParallelNode with proper synchronization (replace stub)
- [ ] Complete WorkflowValidator (circular dependency detection, variable flow, security constraints)
- [ ] Wire ObservabilityManager into execution path (metrics, tracing, health currently disconnected)
- [ ] Drop V1 workflow schema entirely — V2 only, clean break
- [ ] Move persistence implementations (Redis, SQLite, File) out of engine into adapter packages
- [ ] Replace pervasive `any` types in public API with proper types
- [ ] Add ESLint configuration
- [ ] Fix EnvSecretsAdapter tenant isolation (currently shares secrets across tenants)
- [ ] Add comprehensive test suite (target 80%+ coverage for engine package)
- [ ] Write README with install, quickstart, architecture diagram
- [ ] Write Getting Started guide (15-minute tutorial)
- [ ] Write Node Reference docs (all 22+ node types with examples)
- [ ] Write Multi-Tenant Setup guide
- [ ] Write AI Provider Configuration guide with fallback examples
- [ ] Create 5-10 example workflows (hello world through multi-agent AI)
- [ ] Implement MCPToolNode — execute any MCP server tool as a workflow node
- [ ] Implement MCP Server — expose f8synapse workflows as MCP tools
- [ ] Implement A2A (Agent-to-Agent) protocol support for multi-agent orchestration
- [ ] Fix ioredis dependency leak (nodes-core depends on it but only 2 nodes use it)
- [ ] Add proper error messages for missing optional adapters
- [ ] Complete or remove rate limiting (fields exist on TenantContext but nothing enforces them)
- [ ] First npm publish (0.1.0) with verified publint checks

### Out of Scope

<!-- Explicit boundaries. -->

- Visual workflow builder UI — n8n owns this space with $240M; our advantage is code-first DX
- Enterprise features (SSO/SAML/RBAC) — no sales/support infrastructure yet; target indie devs and small teams first
- Non-TypeScript SDKs — depth over breadth; own the TS ecosystem completely
- Cloud hosting platform — self-hosted/embeddable is the differentiator
- Matching n8n's 350+ integrations — MCP support gives us thousands without building them
- Seat-based pricing model — industry moving to usage-based

## Context

F8 Synapse Engine sits at a genuine market intersection that no competitor owns: TypeScript-native + AI-native + embeddable npm package + multi-tenant by design. The AI workflow market is $7.84B (2025) growing to $52.62B (2030) at 46.3% CAGR. Multi-agent system inquiries surged 1,445% from Q1 2024 to Q2 2025.

**Competitive position:** Nearest funded competitors are Inngest ($34M, event-driven but no AI-native features), Trigger.dev ($16M, pivoting to AI agents), n8n ($240M, visual platform not embeddable). Python dominates AI workflows (LangGraph, CrewAI, AutoGen) leaving TypeScript underserved.

**Target audience (equal priority):**
1. SaaS builders embedding workflow automation ("add Zapier-like features to your product")
2. AI developers building multi-agent systems in TypeScript

**Current state:** Architecturally strong (B- overall), with critical gaps: RCE vulnerability in AgentNode, ~6% test coverage, zero documentation, incomplete features shipped as implemented, DAG race condition. The engine works but isn't safe, trustworthy, or discoverable.

**Existing codebase:** ~102 TypeScript files, ~12-15K LoC, 22 node types, 5 persistence backends, 4 AI providers. Monorepo managed with pnpm + Turborepo. Node.js v22, TypeScript 5.9.3, Zod v4.

**Convex is the primary persistence backend.** Memory adapter is secondary. Redis, SQLite, File adapters should work but are lower priority.

## Constraints

- **Tech stack**: TypeScript-only, Node.js v22, pnpm monorepo with Turborepo — established and non-negotiable
- **Architecture**: Embeddable npm package — not a deployable platform; this is the core differentiator
- **Schema**: V2-only going forward — V1 workflow schema will be removed entirely (pre-1.0, clean break is acceptable)
- **Persistence priority**: Convex first-class, Memory second, others maintained but secondary
- **Security**: All security fixes (AgentNode RCE, UUID generation, tenant isolation) must land before any public npm publish
- **Dependencies**: Must not add heavy runtime dependencies — the engine embeds into other apps

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Drop V1 workflow schema | Pre-1.0, no external users; V1/V2 duality confuses every new user | — Pending |
| Convex as primary persistence | Already deeply integrated; growing rapidly in TS/Next.js ecosystem | — Pending |
| Full MCP ecosystem (tool node + server + A2A) | MCP is becoming THE standard (8M+ downloads, adopted by all major AI labs); gives instant access to thousands of integrations | — Pending |
| Real ParallelNode over removal | True concurrent execution with synchronization is a core capability for both workflow automation and multi-agent orchestration | — Pending |
| Target SaaS builders AND AI developers equally | Both audiences align with our strengths; SaaS needs embedding + multi-tenant, AI devs need multi-provider + agent orchestration | — Pending |
| Code-first, no visual UI | n8n owns visual with $240M; developer sentiment favors code-first for complex workflows; JSON workflows are AI-generatable | — Pending |

---
*Last updated: 2026-02-21 after initialization*

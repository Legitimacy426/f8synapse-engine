# F8 Synapse Engine

TypeScript-native AI workflow orchestration, embeddable as an npm package.

<!-- TODO: Add badges after npm publish -->
<!-- ![npm version](https://badge.fury.io/js/@f8synapse%2Fengine.svg) -->
<!-- ![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg) -->
<!-- ![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg) -->

## What is this?

F8 Synapse Engine is a TypeScript-native, multi-tenant AI workflow engine that embeds directly into your TypeScript application. Define workflows as JSON, execute them with built-in resilience (circuit breakers, retries, parallel branches), and integrate with any AI provider — OpenAI, Anthropic, Gemini, or OpenRouter — with automatic fallback.

Each engine instance is scoped to a single tenant, making it safe to embed in multi-tenant SaaS products. Secrets, storage, and execution state are fully isolated per tenant. No shared state between tenants is possible by design.

## Install

```bash
# Core engine + built-in nodes (required)
npm install @f8synapse/engine @f8synapse/nodes-core

# AI nodes (optional — for LLM, Agent, VectorSearch workflows)
npm install @f8synapse/nodes-ai
```

## Quick Example

```typescript
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const engine = createWorkflowEngine(
  { tenantId: 'my-tenant' },
  { nodeRegistry: createConfiguredNodeRegistry(), storage: { provider: 'memory' } }
);

const workflow = {
  name: 'hello-workflow',
  version: '1',
  startNode: 'greet',
  nodes: {
    greet: { id: 'greet', type: 'log', config: { message: 'Hello, {{name}}!' }, next: 'done' },
    done:  { id: 'done',  type: 'end', config: {} }
  }
};

const workflowId = await engine.createWorkflow(workflow);
const result = await engine.executeWorkflow(workflow, { name: 'World' });
console.log(result.status); // "completed"
```

## Architecture

```
                        F8 Synapse Engine
  ┌─────────────────────────────────────────────────────────┐
  │                                                         │
  │   WorkflowEngine                                        │
  │     │                                                   │
  │     ├── NodeRegistry ──► Nodes                          │
  │     │     (25 built-in: log, conditional, loop, ...)    │
  │     │                                                   │
  │     ├── ExecutionOrchestrator                           │
  │     │     (DAG traversal, parallel branches, retries)   │
  │     │                                                   │
  │     ├── StorageManager ──► ExecutionStore               │
  │     │     (memory, Convex, Redis, SQLite, file)         │
  │     │                                                   │
  │     └── TenantContext                                   │
  │           ├── SecretsAdapter (env, memory, Convex)      │
  │           ├── ProviderRegistry                          │
  │           │     (openai, anthropic, gemini, openrouter) │
  │           └── HttpAdapter (SSRF-protected fetch)        │
  │                                                         │
  └─────────────────────────────────────────────────────────┘
```

## Features

- **25 built-in node types** — logic (conditional, switch, loop, parallel), data (transform, template, code), HTTP, queues, AI, subworkflows, and more
- **Multi-provider AI** — OpenAI, Anthropic, Gemini, OpenRouter with automatic fallback when a provider is unavailable
- **Checkpoint and resume** — pause and resume long-running workflows; execution state persisted to your chosen store
- **Multi-tenant isolation** — each engine instance = one tenant; secrets, storage, and AI providers fully scoped
- **DAG parallel execution** — true concurrent branch execution with configurable merge strategies
- **Circuit breaker and retries** — per-node resilience config (maxRetries, backoffMs, circuitBreaker)
- **SSRF protection** — built-in URL validation blocks requests to RFC 1918 / RFC 6598 private ranges
- **Sandboxed code execution** — CodeNode and AgentNode tool implementations run in `isolated-vm`
- **Observability hooks** — pluggable ObservabilityManager for node-level metrics and security events
- **JSON-defined workflows** — no code required for workflow logic; workflows are plain JSON objects

## Examples

Seven runnable TypeScript examples — copy, run, learn:

| # | Example | What it shows |
|---|---------|---------------|
| 01 | [Hello World](examples/01-hello-world.ts) | Minimal workflow — run in under a minute |
| 02 | [HTTP Integration](examples/02-http-integration.ts) | Fetch a public API, extract a field |
| 03 | [AI Generation](examples/03-ai-generation.ts) | OpenAI prompt with graceful API key error handling |
| 04 | [Conditional Routing](examples/04-conditional-routing.ts) | Branch execution on a variable value |
| 05 | [Multi-Agent](examples/05-multi-agent.ts) | Agent with sandboxed tool calls |
| 06 | [Parallel Execution](examples/06-parallel-execution.ts) | Three concurrent branches, merged results |
| 07 | [Checkpoint / Resume](examples/07-checkpoint-resume.ts) | Pause, persist, and resume a workflow |

See [examples/README.md](examples/README.md) for prerequisites and run commands.

## Documentation

| Guide | Description |
|-------|-------------|
| [Getting Started](docs/getting-started.md) | Install, create your first engine, run a workflow in 15 minutes |
| [Node Reference](docs/node-reference.md) | All 25 node types with config schema and example JSON |
| [Multi-Tenant Setup](docs/multi-tenant-setup.md) | Tenant isolation, per-tenant secrets, scoped engine creation |
| [AI Provider Configuration](docs/ai-provider-configuration.md) | OpenAI, Anthropic, Gemini, OpenRouter setup with fallback chains |
| [Advanced Features](docs/advanced-features.md) | Fluent builder API, OpenTelemetry tracing, cron and webhook triggers |

## Packages

| Package | Description | Version |
|---------|-------------|---------|
| `@f8synapse/engine` | Core engine, orchestrator, adapters, providers | 0.1.0 |
| `@f8synapse/nodes-core` | 18 built-in node types (logic, data, integration, utility) | 0.1.1 |
| `@f8synapse/nodes-ai` | 5 AI node types (LLM, agent, vector search, LangChain) | 0.1.0 |
| `@f8synapse/nodes-mcp` | MCP tool node for calling MCP-compatible tool servers | 0.1.0 |
| `@f8synapse/nodes-a2a` | A2A agent node for multi-agent interoperability | 0.1.0 |
| `@f8synapse/adapter-memory` | In-memory execution store for development and testing | 0.1.0 |
| `@f8synapse/adapter-convex` | Convex-backed execution store for production | 0.1.0 |
| `@f8synapse/adapter-postgres` | PostgreSQL-backed execution store and secrets adapter | 0.1.0 |
| `@f8synapse/sdk` | High-level SDK helpers | 0.1.0 |

## License

MIT

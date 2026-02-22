# Phase 5: DX, Ecosystem + Publish - Research

**Researched:** 2026-02-22
**Domain:** npm publish pipeline, OpenTelemetry OTLP, fluent builder DSL, cron/webhook triggers, WaitForApproval human-in-the-loop, per-tenant concurrency, PostgreSQL adapter
**Confidence:** HIGH (codebase analysis direct; library APIs verified via WebSearch against npm/official docs; OTel conventions verified against opentelemetry.io)

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| REL-04 | Per-tenant concurrency limits prevent one tenant's workflows from starving others | `TenantContext.rateLimits.maxConcurrentExecutions` already typed but unenforced. The field is on every engine instance. A `ConcurrencyManager` class using a `Map<tenantId, Semaphore>` pattern, gating `WorkflowEngine.executeWorkflow()` at entry, is the correct enforcement point. No external package needed — a simple promise-based semaphore (10 lines) suffices. |
| REL-05 | Rate limiting enforced on TenantContext (fields exist but nothing enforces them) | `TenantContext.rateLimits.aiRequestsPerMinute` typed but unenforced. A sliding-window token-bucket or fixed-window counter per tenantId, checked before AI provider calls in `ExecutionOrchestrator`, is the correct location. The existing `RateLimiter` class in `packages/engine/src/utils/security.ts` is a starting candidate — verify it covers per-tenant keying. |
| OBS-02 | Engine exports OpenTelemetry OTLP-compatible spans for Datadog/Grafana/Honeycomb | `TracingManager` today is a hand-rolled span tracker that does NOT use the real OTel SDK. It calls `exportToProvider()` which logs but sends no real OTLP data. This must be replaced with actual `@opentelemetry/sdk-node` + `@opentelemetry/exporter-trace-otlp-proto` wiring. TracingManager can be refactored to call real OTel API (`trace.getTracer()`, `tracer.startSpan()`) — the existing span hierarchy (workflow → node → AI call) maps cleanly to OTel parent/child spans. |
| DX-01 | TypeScript fluent builder API in `@f8synapse/sdk` — `workflow().node(...).then(...)` serializes to V2 JSON | `@f8synapse/sdk` currently re-exports engine types only; it has no builder. The `WorkflowDefinitionV2` type (version, start, variables, nodes) is the serialization target. The builder is a plain TypeScript class chain — no external library needed. Pattern: `workflow()` creates `WorkflowBuilder`, `.node(id, type, config)` adds to `nodes` map, `.then(nextId)` sets the previous node's `next` field, `.build()` returns `WorkflowDefinitionV2`. |
| DX-04 | First npm publish (0.1.0) passes `publint` checks across all packages | All packages already have `"pubcheck": "publint"` in scripts and `publint: true` in tsdown config. The turbo `pubcheck` task runs against built dist. Key checks: exports map completeness, no missing type entries, correct `main`/`module`/`types` fields. Six packages total (engine, sdk, nodes-core, nodes-ai, nodes-mcp, nodes-a2a, adapter-memory, adapter-convex, adapter-postgres). |
| DX-05 | `pnpm pack --dry-run` verified — no `workspace:*` protocol strings escape into tarballs | pnpm automatically rewrites `workspace:*` to resolved version strings during `pnpm publish` and `pnpm pack`. The risk is non-pnpm pack tools (e.g., `npm pack`) which do NOT rewrite. Verify with `pnpm pack --dry-run` for each package and inspect the tarball manifest. CI should gate on this check before publish. |
| TRG-01 | Cron/scheduled triggers via IScheduler implementation with node-cron | `IScheduler` interface is already defined (schedule/cancel). `node-cron@3.x` has built-in TypeScript types. Implement `NodeCronScheduler implements IScheduler` in a new `packages/nodes-core/src/triggers/NodeCronScheduler.ts` or in the engine package. `schedule()` wraps `cron.schedule(expression, handler)`, stores `ScheduledTask` by jobId, `cancel()` calls `task.stop()`. |
| TRG-02 | Webhook/event triggers — HTTP endpoint maps external events to workflow execution | `IEventBus` interface is already defined (publish/subscribe). A `WebhookTriggerServer` accepts POST requests at `/webhook/:workflowId`, deserializes payload, and calls `eventBus.publish('webhook.triggered', { workflowId, payload })`. The engine picks this up via IEventBus subscribers. Express (already a dep via nodes-a2a) handles the HTTP layer. |
| TRG-03 | Human-in-the-loop WaitForApprovalNode — suspends execution, emits approval token, resumes on callback | `WorkflowExecution.status` already has `'paused'` as a valid value. `ExecutionCheckpoint` infrastructure already exists. `WaitForApprovalNode` must: set execution to `paused`, save a checkpoint, emit an approval token (UUID) via IEventBus, and return `{ success: true, data: { approvalToken, waiting: true } }`. Resume happens when a caller invokes `engine.resumeWorkflow(checkpointId)`. No new persistence primitives needed. |
| TRG-04 | WaitForApprovalNode uses existing checkpoint/resume infrastructure | `WorkflowEngine.resumeFromCheckpoint(checkpointId, workflow, inputs)` is already implemented. `WaitForApprovalNode` creates a checkpoint (the `createCheckpoint` pattern in `WorkflowEngine` already exists), saves it, returns a token. An external `approveWorkflow(token)` API endpoint looks up the checkpointId by token, calls `engine.executeWorkflow(workflow, inputs, { resumeFromCheckpoint: checkpointId })`. |
| PER-01 | PostgreSQL adapter (`@f8synapse/adapter-postgres`) implements IExecutionStore and ISecretsAdapter | The `IExecutionStore` interface (initialize, save, load, list, saveCheckpoint, getCheckpoints, saveAudit, getAudit, saveWorkflow, getWorkflow, listWorkflows, batch, getStats) must be fully implemented. The `pg` package (node-postgres) is the standard driver with a `Pool` for connection management. Schema: `executions`, `checkpoints`, `audit_trail`, `workflows`, `secrets` tables. |
| PER-02 | Convex adapter remains first-class with full feature parity | `ConvexExecutionStore` is already in `packages/adapter-convex`. Audit: confirm all IExecutionStore methods are implemented (not just stubbed). The existing implementation calls `this.client.query(this.api.executions.*)` — ensure all methods are real, not placeholder throws. |
| PER-03 | Memory adapter is production-ready as secondary option | `MemoryExecutionStore` is already in `packages/adapter-memory`. Audit: confirm it handles multi-tenant keying correctly, that `listWorkflows` and `batch` operations work, and that `getStats` returns accurate data. The class comment says "perfect for development and testing" — the requirement elevates it to "production-ready secondary option" which means ensuring no silent data loss on high volume. |
</phase_requirements>

---

## Summary

Phase 5 is the most diverse phase of the roadmap — seven distinct sub-plans spanning concurrency enforcement, real OpenTelemetry integration, a fluent TypeScript DSL, two trigger implementations, a human-in-the-loop suspension mechanism, a new PostgreSQL adapter package, and the npm publish pipeline. The good news is that the codebase already has most of the scaffolding: `IScheduler`, `IEventBus`, `TenantContext.rateLimits`, `WorkflowExecution.status: 'paused'`, checkpoint/resume infrastructure, `publint` in every package, and `changeset` configured. The gap is that most of this scaffolding is unimplemented wiring.

The largest technical bets are: (1) replacing the hand-rolled `TracingManager` with real OTel SDK spans without breaking the existing `ObservabilityManager` integration, and (2) building the PostgreSQL adapter from scratch with a correct schema that handles multi-tenancy, JSONB storage for workflow state, and migration management. Everything else (fluent builder, concurrency semaphore, WaitForApproval node, IScheduler impl, publish pipeline) is implementation work with well-understood patterns and no risky unknowns.

The npm publish pipeline is already largely pre-configured: tsdown builds dual ESM+CJS with type declarations, `publint` validates every package on every build, `changeset` manages versioning, and pnpm automatically rewrites `workspace:*` strings during publish. The primary publish task (05-07) is about running the checklist and fixing any remaining publint errors.

**Primary recommendation:** Execute plans in this order — 05-01 (concurrency, foundational for reliability), 05-02 (OTel, parallel with 05-03), 05-03 (fluent builder, isolated SDK work), 05-04 (triggers), 05-05 (WaitForApproval + adapter audits), 05-06 (PostgreSQL adapter), 05-07 (publish pipeline).

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@opentelemetry/sdk-node` | `^0.212.0` (latest as of 2026-02-22) | NodeSDK initialization, tracer provider, span context propagation | The canonical OTel Node.js SDK — wraps `@opentelemetry/sdk-trace-node` and sets up global provider |
| `@opentelemetry/exporter-trace-otlp-proto` | matches sdk-node | OTLP trace export over HTTP/protobuf to Datadog/Grafana/Honeycomb | Protobuf encoding is the preferred OTLP format (vs JSON) — lower overhead, widely supported |
| `@opentelemetry/api` | `^1.9.0` | Stable API surface for `trace.getTracer()`, `context.with()`, `SpanStatusCode` | Separate from SDK — consumers import API to instrument without depending on SDK internals |
| `@opentelemetry/semantic-conventions` | `^1.28.0` | Official attribute name constants including `gen_ai.*` conventions | Prevents typos in attribute keys; `SEMATTRS_GEN_AI_SYSTEM`, `SEMATTRS_GEN_AI_REQUEST_MODEL`, etc. |
| `node-cron` | `^3.0.3` | IScheduler implementation — cron expression scheduling | Ships built-in TypeScript types since v3; minimal API (`schedule()`, `ScheduledTask.stop()`); widely used |
| `pg` | `^8.13.0` | PostgreSQL client for `@f8synapse/adapter-postgres` | `node-postgres` — de facto standard Postgres driver for Node.js; Pool-based connection management; ships `@types/pg` |
| `@types/pg` | `^8.11.10` | TypeScript types for `pg` package | Separate types package (not bundled with `pg`); devDependency |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@opentelemetry/exporter-trace-otlp-http` | matches sdk-node | OTLP trace export over HTTP/JSON (alternative to proto) | When protobuf is not available or endpoint requires JSON; less efficient than proto |
| `@opentelemetry/resources` | `^1.28.0` | Resource detection (service.name, deployment.environment) | Annotates all spans with service metadata automatically |
| `@opentelemetry/sdk-trace-base` | matches sdk-node | `ReadableSpan`, `SpanExporter` types for custom exporter if needed | Only if building a custom span exporter |
| `express` | `^4.21.2` | Webhook HTTP server for TRG-02 | Already a dep via `nodes-a2a`; reuse rather than re-add |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `node-cron@3` for TRG-01 | `node-schedule`, `cron` (kelektiv) | `node-schedule` uses date-based scheduling (less cron-native); `cron` (kelektiv) has heavier deps; `node-cron` is lightest with v3 TypeScript support |
| `pg` for adapter-postgres | `postgres` (porsager), `knex`, Drizzle | `postgres` is modern but unfamiliar API; `knex`/Drizzle add query builder complexity; raw `pg` Pool best fits the adapter pattern since IExecutionStore is already a typed interface |
| `@opentelemetry/exporter-trace-otlp-proto` | `@opentelemetry/exporter-trace-otlp-grpc` | gRPC requires `@grpc/grpc-js` (heavy dep, native bindings); HTTP/proto is simpler for typical Datadog/Grafana/Honeycomb endpoints |
| Hand-rolled semaphore for REL-04 | `async-mutex`, `p-limit`, `async-semaphore` | A semaphore is 10 lines of promise code — adding a dep for this is overkill; `async-mutex` would work but introduces unnecessary dependency |
| Fluent builder custom class for DX-01 | `zod` chains, `io-ts`, JSON schema builders | The target is `WorkflowDefinitionV2` — a plain TypeScript class with method chaining is simpler, zero-dep, and exactly what the SDK package should expose |

**Installation (new `packages/adapter-postgres`):**
```bash
pnpm add pg
pnpm add -D @types/pg publint tsdown typescript
```

**Installation (changes to `packages/engine` for OTel):**
```bash
pnpm add @opentelemetry/sdk-node @opentelemetry/api @opentelemetry/exporter-trace-otlp-proto @opentelemetry/semantic-conventions @opentelemetry/resources
```

**Installation (changes to `packages/nodes-core` for TRG-01):**
```bash
pnpm add node-cron
```

---

## Architecture Patterns

### Recommended Project Structure

```
packages/
├── engine/src/
│   ├── engine/
│   │   ├── ConcurrencyManager.ts    # NEW: per-tenant semaphore map (REL-04)
│   │   ├── WorkflowEngine.ts        # PATCH: gate executeWorkflow() through ConcurrencyManager
│   ├── observability/
│   │   ├── tracing/
│   │   │   ├── TracingManager.ts    # PATCH: replace hand-rolled spans with real OTel SDK calls
│   │   │   └── OtlpExporter.ts     # NEW: NodeSDK init helper, OTLPTraceExporter config
│   │   └── ObservabilityManager.ts # NO CHANGE (already wires TracingManager)
├── adapter-postgres/               # NEW PACKAGE
│   └── src/
│       ├── index.ts
│       ├── PostgresExecutionStore.ts
│       ├── PostgresSecretsAdapter.ts
│       └── schema.sql              # reference DDL (applied externally)
├── nodes-core/src/
│   ├── triggers/
│   │   ├── NodeCronScheduler.ts    # NEW: IScheduler impl (TRG-01)
│   │   └── WebhookTriggerServer.ts # NEW: HTTP webhook → IEventBus (TRG-02)
│   └── nodes/
│       └── workflow/
│           └── WaitForApprovalNode.ts  # NEW: human-in-the-loop pause (TRG-03, TRG-04)
├── sdk/src/
│   ├── index.ts                    # PATCH: export WorkflowBuilder
│   └── builder/
│       └── WorkflowBuilder.ts      # NEW: fluent builder API (DX-01)
```

### Pattern 1: Per-Tenant Concurrency Semaphore (REL-04)

**What:** A `Map<tenantId, Semaphore>` maintained inside `WorkflowEngine`. A semaphore is a counter + waitlist of promises. `acquire()` decrements counter or queues; `release()` increments and resolves the next waiter.

**When to use:** Every `executeWorkflow()` call acquires a permit before execution and releases after.

**Example:**
```typescript
// ConcurrencyManager.ts — no external deps
export class Semaphore {
  private queue: Array<() => void> = [];
  constructor(private permits: number) {}

  acquire(): Promise<void> {
    if (this.permits > 0) { this.permits--; return Promise.resolve(); }
    return new Promise(resolve => this.queue.push(resolve));
  }

  release(): void {
    if (this.queue.length > 0) { this.queue.shift()!(); }
    else { this.permits++; }
  }
}

export class ConcurrencyManager {
  private semaphores = new Map<string, Semaphore>();

  getOrCreate(tenantId: string, maxConcurrent: number): Semaphore {
    if (!this.semaphores.has(tenantId)) {
      this.semaphores.set(tenantId, new Semaphore(maxConcurrent));
    }
    return this.semaphores.get(tenantId)!;
  }
}
```

```typescript
// WorkflowEngine.ts — gate in executeWorkflow()
async executeWorkflow(workflowInput, inputs, options) {
  const max = this.tenantContext.rateLimits?.maxConcurrentExecutions ?? Infinity;
  if (max !== Infinity) {
    const sem = this.concurrencyManager.getOrCreate(this.tenantContext.tenantId, max);
    await sem.acquire();
    try {
      return await this._executeWorkflowInternal(workflowInput, inputs, options);
    } finally {
      sem.release();
    }
  }
  return this._executeWorkflowInternal(workflowInput, inputs, options);
}
```

### Pattern 2: Real OpenTelemetry SDK Integration (OBS-02)

**What:** Replace the hand-rolled `TracingManager` internals with real OTel API calls. The `NodeSDK` is initialized once at application startup. `TracingManager` then calls `trace.getTracer('f8synapse')` to get a real tracer and uses `tracer.startSpan()` / `span.end()`.

**Critical constraint:** `NodeSDK.start()` MUST be called before any other imports. In a library, the consumer (not the library) calls `NodeSDK.start()`. The engine should expose an `initializeTracing(config)` helper, not call `NodeSDK.start()` itself.

**gen_ai semantic conventions (OBS-02):**
- `gen_ai.system`: provider name (`openai`, `anthropic`, `google`)
- `gen_ai.request.model`: model name (`gpt-4o`, `claude-3-7-sonnet`)
- `gen_ai.operation.name`: `chat`, `text_completion`
- `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`
- Span name format: `{gen_ai.operation.name} {gen_ai.request.model}`

**Example:**
```typescript
// OtlpExporter.ts — consumer-called SDK init helper
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

export function initializeOtlpTracing(config: {
  endpoint: string;        // e.g. "http://localhost:4318/v1/traces"
  serviceName: string;
  environment?: string;
  headers?: Record<string, string>;
}): NodeSDK {
  const sdk = new NodeSDK({
    resource: new Resource({
      [SEMRESATTRS_SERVICE_NAME]: config.serviceName,
    }),
    traceExporter: new OTLPTraceExporter({
      url: config.endpoint,
      headers: config.headers ?? {},
    }),
  });
  sdk.start();
  return sdk;
}
```

```typescript
// TracingManager.ts — use real OTel API internally
import { trace, SpanStatusCode, SpanKind } from '@opentelemetry/api';
import { SEMATTRS_GEN_AI_SYSTEM, SEMATTRS_GEN_AI_REQUEST_MODEL } from '@opentelemetry/semantic-conventions';

const tracer = trace.getTracer('f8synapse-engine', '0.1.0');

// In startWorkflowTrace():
const span = tracer.startSpan(`workflow ${workflowName}`, {
  kind: SpanKind.SERVER,
  attributes: { 'workflow.id': workflowId, 'execution.id': executionId }
});

// In startAISpan():
const span = tracer.startSpan(`${operation} ${model}`, {
  kind: SpanKind.CLIENT,
  attributes: {
    [SEMATTRS_GEN_AI_SYSTEM]: provider,
    [SEMATTRS_GEN_AI_REQUEST_MODEL]: model,
  }
});
```

### Pattern 3: Fluent Builder API (DX-01)

**What:** A method-chaining builder class in `@f8synapse/sdk` that constructs a `WorkflowDefinitionV2`. Each method returns `this` for chaining. `.build()` returns the V2 JSON.

**Example:**
```typescript
// WorkflowBuilder.ts
import type { WorkflowDefinitionV2, NodeDefinition } from '@f8synapse/engine';

export class WorkflowBuilder {
  private _name = 'workflow';
  private _start = '';
  private _variables: Record<string, unknown> = {};
  private _nodes: Record<string, NodeDefinition> = {};
  private _lastNodeId: string | null = null;

  name(n: string): this { this._name = n; return this; }
  variables(v: Record<string, unknown>): this { this._variables = v; return this; }

  node(id: string, type: string, config: Record<string, unknown> = {}): this {
    if (!this._start) this._start = id;
    this._nodes[id] = { id, type, config };
    if (this._lastNodeId) {
      (this._nodes[this._lastNodeId] as NodeDefinition).next = id;
    }
    this._lastNodeId = id;
    return this;
  }

  // Explicit next override
  then(nextId: string): this {
    if (this._lastNodeId) {
      (this._nodes[this._lastNodeId] as NodeDefinition).next = nextId;
    }
    return this;
  }

  build(): WorkflowDefinitionV2 {
    return {
      version: 2,
      name: this._name,
      start: this._start,
      variables: this._variables,
      nodes: this._nodes,
    };
  }
}

export function workflow(name?: string): WorkflowBuilder {
  const b = new WorkflowBuilder();
  return name ? b.name(name) : b;
}
```

### Pattern 4: IScheduler Implementation with node-cron (TRG-01)

**What:** `NodeCronScheduler implements IScheduler` wraps `node-cron`'s `schedule()` function. Stores active `ScheduledTask` instances by jobId to support cancellation.

**Example:**
```typescript
import * as cron from 'node-cron';
import { IScheduler } from '@f8synapse/engine';

export class NodeCronScheduler implements IScheduler {
  private tasks = new Map<string, cron.ScheduledTask>();

  async schedule(jobId: string, cronExpression: string, handler: () => Promise<void>): Promise<void> {
    if (this.tasks.has(jobId)) {
      this.tasks.get(jobId)!.stop();
    }
    const task = cron.schedule(cronExpression, async () => { await handler(); });
    this.tasks.set(jobId, task);
  }

  async cancel(jobId: string): Promise<void> {
    const task = this.tasks.get(jobId);
    if (task) { task.stop(); this.tasks.delete(jobId); }
  }
}
```

### Pattern 5: WaitForApprovalNode (TRG-03 + TRG-04)

**What:** A node that suspends execution by setting status to `paused`, storing a checkpoint, emitting an approval token via `IEventBus`, and returning a special result that signals the orchestrator to halt.

**Critical design point:** The orchestrator must recognize the `waiting: true` result and NOT continue to the next node. This requires either a special result field or a status check.

**Resume flow:** An external HTTP endpoint (e.g., `POST /approvals/:token`) retrieves the checkpoint ID associated with the token, then calls `engine.executeWorkflow(workflow, {}, { resumeFromCheckpoint: checkpointId })`.

**Token → checkpoint mapping:** Must be persisted. Options: (a) embed in the token itself as a signed JWT (no extra storage), (b) store in a `Map<token, checkpointId>` in memory (lost on restart), (c) store in `IExecutionStore` via a new AuditEntry with `eventType: 'approval_requested'` (durable). Option (c) is correct for TRG-04 compliance.

```typescript
// WaitForApprovalNode.ts — simplified pattern
export class WaitForApprovalNode implements INodeImplementation {
  async execute(config, context, tenantContext) {
    const token = crypto.randomUUID();
    // Store token → executionId mapping in eventBus or IExecutionStore audit
    await tenantContext?.eventBus?.publish('approval.requested', {
      token,
      executionId: context.executionId,
      prompt: config.prompt,
    });
    // Signal orchestrator to pause — return waiting flag
    return {
      success: true,
      data: { approvalToken: token, waiting: true },
      nextNode: undefined,  // halt routing
    };
  }
}
```

### Pattern 6: PostgreSQL Adapter Schema (PER-01)

**What:** A new `@f8synapse/adapter-postgres` package implementing `IExecutionStore` and `ISecretsAdapter` using `pg.Pool`. The schema uses JSONB for `state`, `variables`, `results` columns.

**Schema design principles:**
- JSONB for flexible state (no schema migration per field add)
- `tenant_id` column on all tables (not separate schemas — simpler for small deployments)
- Indexes on `(tenant_id, status)` and `(tenant_id, workflow_id)` for list queries
- `secrets` table with `(tenant_id, key, value_encrypted)` — encryption at rest is out of scope for 0.1.0 but the column name should be future-proof

**Example DDL (reference, applied by consumer):**
```sql
CREATE TABLE IF NOT EXISTS f8synapse_executions (
  id          UUID PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  workflow_id UUID NOT NULL,
  status      TEXT NOT NULL,
  state       JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON f8synapse_executions (tenant_id, status);
CREATE INDEX ON f8synapse_executions (tenant_id, workflow_id);

CREATE TABLE IF NOT EXISTS f8synapse_checkpoints (
  id           UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES f8synapse_executions(id),
  tenant_id    TEXT NOT NULL,
  node_id      TEXT NOT NULL,
  state        JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS f8synapse_audit (
  id           UUID PRIMARY KEY,
  execution_id UUID NOT NULL,
  tenant_id    TEXT NOT NULL,
  event_type   TEXT NOT NULL,
  node_id      TEXT,
  details      JSONB,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS f8synapse_workflows (
  id          TEXT NOT NULL,
  tenant_id   TEXT NOT NULL,
  definition  JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (id, tenant_id)
);

CREATE TABLE IF NOT EXISTS f8synapse_secrets (
  tenant_id   TEXT NOT NULL,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
```

```typescript
// PostgresExecutionStore.ts — constructor pattern
import { Pool } from 'pg';
import type { IExecutionStore } from '@f8synapse/engine';

export class PostgresExecutionStore implements IExecutionStore {
  private pool: Pool;

  constructor(private tenantId: string, connectionString: string) {
    this.pool = new Pool({ connectionString, max: 10 });
  }

  async initialize(): Promise<StorageOperationResult<void>> {
    // Run CREATE TABLE IF NOT EXISTS (idempotent)
    await this.pool.query(SCHEMA_DDL);
    return { success: true };
  }
  // ... full implementation of all IExecutionStore methods
}
```

### Pattern 7: npm Publish Pipeline (DX-04 + DX-05)

**What:** The existing toolchain (tsdown + publint + changeset + pnpm publish) is nearly complete. The remaining work is running the checklist.

**Publish checklist:**
1. `pnpm build` — all packages build clean
2. `pnpm pubcheck` — `publint` passes for all packages (zero errors)
3. `pnpm pack --dry-run` — verify for each package: no `workspace:*` strings in tarball
4. `changeset add` — create changeset for 0.1.0 release
5. `changeset version` — bump all packages to 0.1.0
6. `pnpm install` — refresh lockfile with real versions
7. `pnpm publish -r --access public` — publish all packages

**Packages to publish (7 total):**
- `@f8synapse/engine`
- `@f8synapse/sdk`
- `@f8synapse/nodes-core`
- `@f8synapse/nodes-ai`
- `@f8synapse/nodes-mcp` (Phase 3)
- `@f8synapse/nodes-a2a` (Phase 4)
- `@f8synapse/adapter-memory`
- `@f8synapse/adapter-convex`
- `@f8synapse/adapter-postgres` (Phase 5, new)

**Note:** The roadmap says "six packages" but the current repo has more. The plan should enumerate the exact count.

### Anti-Patterns to Avoid

- **Calling `NodeSDK.start()` inside the engine library:** Consumers initialize OTel, not libraries. The engine should use `trace.getTracer()` (a no-op when no SDK is initialized) and provide an `initializeOtlpTracing()` helper as an opt-in export.
- **Storing approval tokens only in memory:** On restart, pending approvals become orphaned. Use IExecutionStore audit entries.
- **Creating a per-request pg.Client:** Always use `pg.Pool`. Pool reuses connections; per-request Client exhausts connections.
- **Running `npm pack` (not `pnpm pack`) to verify tarballs:** Only `pnpm pack` rewrites `workspace:*` protocols. `npm pack` will leave them in and the publish will fail.
- **Publishing before `publint` passes:** publint catches missing `exports` entries, wrong `main`/`types` paths, and CJS/ESM mismatch — fix before publish, not after.
- **Blocking the event loop in the semaphore:** The `Semaphore.release()` must call `resolve()` via microtask queue, not synchronously in a tight loop. The promise-resolve pattern already handles this correctly.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OTLP span export | Custom HTTP sender to Datadog/Grafana | `@opentelemetry/exporter-trace-otlp-proto` | Protocol framing, retry, batching are non-trivial; OTel exporter handles all of it |
| Cron expression parsing | Custom cron parser | `node-cron@3` | Timezone handling, DST, special expressions (`@hourly`) have many edge cases |
| PostgreSQL schema migration | Custom migration runner | Idempotent `CREATE TABLE IF NOT EXISTS` DDL applied in `initialize()` | For 0.1.0 scope, migration tooling (Flyway, node-pg-migrate) adds too much complexity; idempotent DDL is sufficient |
| Semaphore | `p-limit`, `async-mutex` | 10-line `Semaphore` class | External dep for 10 lines is not justified; the primitive is trivial |

**Key insight:** OpenTelemetry is where NOT hand-rolling matters most. The existing `TracingManager` is a hand-rolled OTel-like system that sends no real data. The difference between "OTel-like" and "real OTel" is the entire value of OBS-02 — Datadog/Grafana/Honeycomb need real OTLP wire protocol.

---

## Common Pitfalls

### Pitfall 1: OTel SDK Initialization Order

**What goes wrong:** `trace.getTracer()` returns a no-op tracer if called before `NodeSDK.start()`. Spans are silently dropped.

**Why it happens:** The OTel API uses a global provider. If nothing registers a real provider, the no-op provider is used.

**How to avoid:** Document clearly that `initializeOtlpTracing()` must be called before creating the engine. In tests, call it (or mock the tracer) before engine instantiation.

**Warning signs:** Spans appear locally (console exporter) but never in Datadog/Grafana. No errors — silent no-ops.

### Pitfall 2: pnpm workspace:* in Published Tarballs

**What goes wrong:** If `pnpm publish` is run with non-standard flags or a toolchain bypasses pnpm's pack phase, `workspace:*` strings survive into the tarball's `package.json`. Installing from npm then fails with "Cannot find package '@f8synapse/engine' with version 'workspace:*'".

**Why it happens:** Only `pnpm pack` (not `npm pack`) rewrites workspace protocols. CI that uses `npm publish` or raw `npm pack` skips the rewrite.

**How to avoid:** Always use `pnpm publish -r` (not `npm publish`). Verify with `pnpm pack --dry-run` per package and grep the manifest for `workspace:`.

**Warning signs:** `pnpm pack --dry-run` output shows `"@f8synapse/engine": "workspace:*"` in any `dependencies` field.

### Pitfall 3: WaitForApproval Checkpointing Race

**What goes wrong:** The orchestrator sees `waiting: true` in the node result but continues to the next node before the checkpoint is saved. The execution status is set to `paused` after the node runs — but if the checkpoint save fails, the execution is stuck in an inconsistent state.

**Why it happens:** `WaitForApprovalNode.execute()` returns before the async checkpoint save completes, and the orchestrator routing happens immediately.

**How to avoid:** The node must `await` the checkpoint save before returning. Alternatively, the `afterNode` hook (already wired in `WorkflowEngine`) can create the checkpoint — but the `waiting: true` signal must halt routing, which requires orchestrator changes.

**Warning signs:** Workflow shows `paused` status but `getCheckpoints()` returns empty.

### Pitfall 4: Convex Adapter Feature Gaps (PER-02)

**What goes wrong:** `ConvexExecutionStore` methods that are not yet implemented (stubs that throw `'not implemented'`) are hidden in a deployed Convex instance. PER-02 requires "full feature parity" but the stubs may not be obviously broken in development.

**Why it happens:** The Convex adapter depends on a generated `api` object (`convex/generated`) that must be created by running `convex dev` in the consuming application. The adapter code stubs methods because it cannot test against a real Convex instance in the monorepo.

**How to avoid:** Audit every method in `ConvexExecutionStore` against the `IExecutionStore` interface. Mark clearly which methods require Convex schema queries (require `api` object) and which are stubs.

**Warning signs:** `ConvexExecutionStore.getStats()` or `batch()` throws `Error: not implemented`.

### Pitfall 5: publint Errors on CJS/ESM Types

**What goes wrong:** `publint` reports `"types" field in "exports['.']['require'] resolves to a .d.mts file, but only .d.cts files are allowed when "type" is "require"` or vice versa.

**Why it happens:** tsdown generates `.d.mts` for ESM and `.d.cts` for CJS. If the `exports` map in `package.json` points the `require.types` to `.d.mts` (copy-paste error), publint rejects it.

**How to avoid:** Every package's `exports` must follow the exact pattern:
```json
{
  "import": { "types": "./dist/index.d.mts", "default": "./dist/index.mjs" },
  "require": { "types": "./dist/index.d.cts", "default": "./dist/index.cjs" }
}
```
Verify: tsdown already generates both via `format: ['esm', 'cjs'], dts: true`. The package.json template is consistent across the monorepo — replicate it exactly for `adapter-postgres`.

---

## Code Examples

Verified patterns from official sources and codebase analysis:

### OpenTelemetry NodeSDK initialization (consumer-side)
```typescript
// Source: https://opentelemetry.io/docs/languages/js/getting-started/nodejs/
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

const sdk = new NodeSDK({
  resource: new Resource({ [SEMRESATTRS_SERVICE_NAME]: 'my-service' }),
  traceExporter: new OTLPTraceExporter({
    url: 'http://localhost:4318/v1/traces',
  }),
});
sdk.start();
// sdk.shutdown() on process exit
```

### node-cron schedule + cancel (TRG-01)
```typescript
// Source: https://github.com/node-cron/node-cron (v3 API)
import * as cron from 'node-cron';

const task = cron.schedule('*/5 * * * *', async () => {
  await myHandler();
}); // starts immediately (scheduled: true by default)

task.stop(); // cancel
```

### pg Pool query pattern (PER-01)
```typescript
// Source: https://node-postgres.com/features/pooling
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

// Query pattern (never forget parameterized queries)
const result = await pool.query<{ id: string; state: object }>(
  'SELECT id, state FROM f8synapse_executions WHERE tenant_id = $1 AND id = $2',
  [tenantId, executionId]
);
const row = result.rows[0];
```

### pnpm workspace:* verification
```bash
# Source: https://pnpm.io/cli/publish
pnpm pack --dry-run 2>&1 | grep "workspace:"
# Expected output: (empty — no workspace: strings in tarball manifest)

# To verify tarball contents more thoroughly:
pnpm pack
tar -tzf f8synapse-engine-*.tgz | head -20
# Then inspect package/package.json in the tarball
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Hand-rolled span tracking (TracingManager current state) | Real OTel SDK + OTLP exporter | N/A (never upgraded) | OBS-02 requires the upgrade — current TracingManager sends zero real telemetry |
| `workspace:^version` in pnpm | `workspace:*` + automatic version rewrite on publish | pnpm 6+ | `workspace:*` is idiomatic; pnpm replaces `*` with exact version on publish |
| Separate `@types/node-cron` package | Built-in TypeScript types since v3 | node-cron v3.0 (2022) | No separate `@types/node-cron` needed for v3 |
| `changeset publish` | `pnpm publish -r` (pnpm-native) | Always | pnpm workspaces prefers `pnpm publish -r`; changeset CLI `publish` also works but `pnpm publish -r` is simpler for first release |

**Deprecated/outdated:**
- `@types/node-cron`: Unnecessary for node-cron v3+ which ships its own types. Do NOT add as devDependency.
- Custom OTel-like tracing (current TracingManager): The implementation works for internal metrics but cannot export to Datadog/Grafana. Must be replaced for OBS-02.

---

## Open Questions

1. **How many packages are in scope for 0.1.0 publish?**
   - What we know: Current packages directory has 8 packages (engine, sdk, nodes-core, nodes-ai, nodes-mcp, nodes-a2a, adapter-memory, adapter-convex). Phase 5 adds adapter-postgres = 9.
   - What's unclear: The roadmap says "six packages" in the success criteria — this may be stale from before nodes-mcp and nodes-a2a were added.
   - Recommendation: The plan should enumerate all packages explicitly. Publish all that are ready; don't hold back publishable packages.

2. **Does `WaitForApprovalNode` need a new `paused` orchestrator exit path, or is the current `waiting: true` return sufficient?**
   - What we know: `WorkflowExecution.status` has `'paused'` already. The orchestrator currently routes based on `nextNode` field in `NodeResult`.
   - What's unclear: Whether returning `nextNode: undefined` from a node halts execution naturally (it might cause an error rather than a clean pause), or whether the orchestrator needs an explicit `waiting: true` check.
   - Recommendation: Audit `ExecutionOrchestrator.executeNode()` and `WorkflowEngine.executeWorkflow()` during plan 05-05 to confirm the halt behavior before implementing `WaitForApprovalNode`.

3. **Should `initializeOtlpTracing()` live in `@f8synapse/engine` or `@f8synapse/sdk`?**
   - What we know: The engine should not force OTel as a dependency. The SDK is the consumer-facing entry point.
   - What's unclear: Whether adding `@opentelemetry/sdk-node` to `engine` (where TracingManager lives) is acceptable if it's a peerDependency.
   - Recommendation: Keep OTel as `peerDependencies` in `@f8synapse/engine` (optional, not required). Export `initializeOtlpTracing()` from `@f8synapse/sdk` where consumers expect convenience helpers. TracingManager uses `@opentelemetry/api` directly (which is always a no-op when no SDK is registered).

4. **Does the Memory adapter need persistence beyond process lifetime to qualify as "production-ready"?**
   - What we know: PER-03 says "production-ready as secondary option." The current MemoryExecutionStore is explicitly documented as ephemeral.
   - What's unclear: Whether "production-ready" means durable or just "no bugs, correct behavior, well-tested."
   - Recommendation: Treat PER-03 as "correct, well-tested, documented" — not durable. Durability is what PostgreSQL and Convex adapters are for. Document the trade-off explicitly.

---

## Sources

### Primary (HIGH confidence)
- Codebase direct analysis — `packages/engine/src/engine/types.ts`, `WorkflowEngine.ts`, `factory.ts`, `ExecutionOrchestrator.ts`, `TracingManager.ts`, `ObservabilityManager.ts`, `persistence/StorageManager.ts`, `adapter-memory/src/MemoryExecutionStore.ts`, `adapter-convex/src/ConvexExecutionStore.ts`, `sdk/src/index.ts`, `packages/engine/src/engine/interfaces/IScheduler.ts`, `IEventBus.ts`
- Codebase direct analysis — `packages/engine/package.json`, `packages/sdk/package.json`, `packages/adapter-memory/package.json` (tsdown + publint + exports config)
- Codebase direct analysis — `pnpm-workspace.yaml`, `turbo.json`, `.changeset/config.json`
- `https://opentelemetry.io/docs/languages/js/getting-started/nodejs/` — NodeSDK init pattern
- `https://opentelemetry.io/docs/languages/js/exporters/` — OTLP exporter packages
- `https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-spans/` — gen_ai semantic convention attributes
- `https://github.com/node-cron/node-cron` — v3 API (built-in TypeScript types)
- `https://node-postgres.com/features/pooling` — pg Pool pattern
- `https://pnpm.io/cli/publish` — workspace:* rewrite behavior

### Secondary (MEDIUM confidence)
- WebSearch results confirmed: `@opentelemetry/sdk-node@0.212.0` current as of 2026-02-22 (from npm search result)
- WebSearch results confirmed: `node-cron@3` ships built-in TypeScript types (no `@types/node-cron` needed)
- WebSearch results confirmed: pnpm automatically rewrites `workspace:*` on `pnpm publish` and `pnpm pack`
- WebSearch results: Inngest concurrency keys pattern for per-tenant fair queuing (medium confidence — architectural reference only)

### Tertiary (LOW confidence)
- `pg@8.13.0` version number — verified from npm search but version may have advanced; install latest `^8.x`
- `@opentelemetry/semantic-conventions` package name for gen_ai constants — the exact constant names (`SEMATTRS_GEN_AI_SYSTEM`) may differ in the current npm version; verify against installed version

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — library names and patterns verified via official docs and npm; version numbers are approximate (pin to `^` ranges)
- Architecture: HIGH — based on direct codebase analysis; all integration points identified by reading actual source
- Pitfalls: HIGH — OTel initialization order and workspace:* rewrite are documented behaviors; WaitForApproval checkpoint race is structural analysis of existing code

**Research date:** 2026-02-22
**Valid until:** 2026-03-22 (OTel API changes slowly; node-cron v3 API stable; pg Pool pattern stable; pnpm workspace behavior stable)

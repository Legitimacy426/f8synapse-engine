# Advanced Features

Features for production deployments: fluent workflow builder, OpenTelemetry tracing, and scheduled/webhook triggers.

---

## Fluent Workflow Builder

The fluent builder lets you construct workflows in TypeScript without writing raw JSON objects. Import the `workflow()` factory from `@f8synapse/sdk`.

### Installation

`@f8synapse/sdk` is included in the standard workspace packages. No additional install required.

### API

```typescript
import { workflow } from '@f8synapse/sdk';
```

The builder exposes a chainable API:

| Method | Signature | Description |
|--------|-----------|-------------|
| `workflow(name?)` | `(name?: string) => WorkflowBuilder` | Factory — creates a new builder, sets optional name |
| `.variables(v)` | `(v: Record<string, unknown>) => this` | Sets workflow-level variables available to all nodes |
| `.node(id, type, config?)` | `(id: string, type: string, config?: Record<string, unknown>) => this` | Adds a node; the first node added becomes the start node |
| `.then(nextId)` | `(nextId: string) => this` | Overrides the auto-chain `next` for the last added node |
| `.build()` | `() => WorkflowDefinitionV2` | Returns the completed workflow definition |

**Auto-chaining:** Sequential `.node()` calls automatically set `next` from each node to the following one. Use `.then(nextId)` to override this for branching.

**`.build()` returns a `WorkflowDefinitionV2`** — pass it directly to `engine.executeWorkflow()`.

### Example: 3-Node Sequential Workflow

```typescript
import { workflow } from '@f8synapse/sdk';
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const tenantContext = { tenantId: 'my-tenant' };
const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Build a 3-node workflow: set → log → end
const def = workflow('my-flow')
  .variables({ greeting: 'Hello from the fluent builder!' })
  .node('init', 'set', { variable: 'message', value: '{{variables.greeting}}' })
  .node('print', 'log', { level: 'info', message: '{{variables.message}}' })
  .node('done', 'end', { success: true, output: { status: 'complete' } })
  .build();

const result = await engine.executeWorkflow(def, {});
console.log('Status:', result.status);
await engine.close();
```

### Example: Branching Workflow with `.then()`

Use `.then()` to create conditional paths where nodes do not chain sequentially:

```typescript
import { workflow } from '@f8synapse/sdk';

// Nodes are added in any order; .then() sets explicit next targets
const def = workflow('branching-flow')
  .variables({ score: 75 })
  .node('check', 'conditional', {
    condition: '{{variables.score}} >= 60',
    trueNext: 'pass',
    falseNext: 'fail',
  })
  .node('pass', 'log', { level: 'info', message: 'Passed with score {{variables.score}}' })
  .then('done')                    // pass → done (override auto-chain)
  .node('fail', 'log', { level: 'warn', message: 'Failed with score {{variables.score}}' })
  .then('done')                    // fail → done (override auto-chain)
  .node('done', 'end', { success: true })
  .build();
```

### Notes

- The first `.node()` call sets the `start` node automatically.
- Calling `.then()` before adding any node is a no-op (safe to ignore).
- `.build()` returns a plain data structure — no builder state is attached, so it is safe to serialize or pass across module boundaries.

---

## OpenTelemetry Tracing

F8 Synapse Engine emits OpenTelemetry spans for every node execution. To export traces to an observability backend, call `initializeOtlpTracing()` before executing workflows.

### Installation

The engine itself only depends on `@opentelemetry/api`. The OTLP exporter and SDK are optional peer dependencies — the engine loads without them, and only fails if `initializeOtlpTracing()` is called when they are absent.

```bash
npm install @opentelemetry/sdk-node \
            @opentelemetry/exporter-trace-otlp-proto \
            @opentelemetry/resources \
            @opentelemetry/semantic-conventions
```

### API

```typescript
import { initializeOtlpTracing } from '@f8synapse/engine';
```

**`initializeOtlpTracing(config: OtlpTracingConfig): Promise<{ shutdown(): Promise<void> }>`**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `endpoint` | `string` | Yes | OTLP collector URL (e.g. `https://api.honeycomb.io` or `http://localhost:4318`) |
| `serviceName` | `string` | Yes | Service name as it appears in your tracing backend |
| `environment` | `string` | No | Deployment environment (e.g. `'production'`, `'staging'`) |
| `headers` | `Record<string, string>` | No | Additional HTTP headers (e.g. API keys for Honeycomb, Grafana Cloud) |

Returns an object with a `shutdown()` method — call it on process exit to flush pending spans.

### What the Engine Emits

The engine automatically creates spans for each node execution using `gen_ai.*` semantic convention attributes:

- `gen_ai.system` — node type
- `gen_ai.operation.name` — `"execute"`
- Span name: `{nodeType}.execute`
- Span status: `OK` on success, `ERROR` with exception event on failure

These follow the [OpenTelemetry Generative AI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/).

### Example: Honeycomb

```typescript
import { initializeOtlpTracing, createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

// Initialize OTel before creating the engine
const sdk = await initializeOtlpTracing({
  endpoint: 'https://api.honeycomb.io',
  serviceName: 'my-app',
  environment: 'production',
  headers: { 'x-honeycomb-team': process.env.HONEYCOMB_API_KEY! },
});

const engine = createWorkflowEngine({ tenantId: 'my-tenant' }, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Execute workflows — spans are emitted automatically
const result = await engine.executeWorkflow(myWorkflow, {});

// Flush traces on exit
process.on('SIGTERM', async () => {
  await sdk.shutdown();
  process.exit(0);
});
```

### Example: Datadog

```typescript
const sdk = await initializeOtlpTracing({
  endpoint: 'https://trace.agent.datadoghq.com',
  serviceName: 'my-app',
  environment: 'production',
  headers: {
    'DD-API-KEY': process.env.DD_API_KEY!,
    'DD-APPLICATION-KEY': process.env.DD_APP_KEY!,
  },
});
```

### Example: Local Collector (development)

```typescript
const sdk = await initializeOtlpTracing({
  endpoint: 'http://localhost:4318',
  serviceName: 'my-app',
  environment: 'development',
});
```

Start a local collector with Docker:

```bash
docker run -p 4318:4318 otel/opentelemetry-collector-dev
```

### Notes

- Call `initializeOtlpTracing()` **before** creating the engine — spans from node execution are emitted immediately on execution.
- The engine only requires `@opentelemetry/api` at import time; SDK packages are loaded via dynamic `import()` inside `initializeOtlpTracing()`.
- Missing peer dependencies throw an `Error` with the exact `npm install` command needed.

---

## Cron / Scheduled Triggers

`NodeCronScheduler` allows you to trigger workflow executions on a time-based schedule using standard cron expressions.

### Installation

`NodeCronScheduler` is included in `@f8synapse/nodes-core`. No additional install required.

### API

```typescript
import { NodeCronScheduler } from '@f8synapse/nodes-core';
```

**Constructor**

```typescript
const scheduler = new NodeCronScheduler();
```

No arguments required.

**Methods**

| Method | Signature | Description |
|--------|-----------|-------------|
| `schedule` | `(jobId: string, cronExpression: string, handler: () => Promise<void>) => Promise<void>` | Registers a recurring job. If `jobId` already exists, the previous job is stopped first (upsert semantics). |
| `cancel` | `(jobId: string) => Promise<void>` | Stops and removes a job. No-op if the job does not exist (idempotent). |
| `destroy` | `() => void` | Stops all running jobs. Call on application shutdown. |

**Cron expression format:** Uses [node-cron](https://github.com/node-cron/node-cron) standard format — `second minute hour day month weekday`.

### Example: Daily Workflow at 9am

```typescript
import { NodeCronScheduler } from '@f8synapse/nodes-core';
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
import { workflow } from '@f8synapse/sdk';

const engine = createWorkflowEngine({ tenantId: 'my-tenant' }, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

const dailyWorkflow = workflow('daily-report')
  .node('run', 'log', { level: 'info', message: 'Running daily report...' })
  .node('done', 'end', { success: true })
  .build();

const scheduler = new NodeCronScheduler();

// Schedule: 9:00 AM every day (minute=0, hour=9)
await scheduler.schedule('daily-report', '0 9 * * *', async () => {
  const result = await engine.executeWorkflow(dailyWorkflow, {});
  console.log('Daily report status:', result.status);
});

console.log('Scheduler running. Press Ctrl+C to stop.');

// Clean up on shutdown
process.on('SIGTERM', () => {
  scheduler.destroy();
  process.exit(0);
});
```

### Notes

- `schedule()` uses **upsert semantics**: re-scheduling the same `jobId` stops the old job before registering the new one.
- `cancel()` is **idempotent**: safe to call even if the job was never scheduled.
- `destroy()` is intended for graceful shutdown in long-running server processes.

---

## Webhook / Event Triggers

`WebhookTriggerServer` exposes an HTTP endpoint that receives POST requests and publishes them to an `IEventBus`. Use it to trigger workflow executions from external systems (CI/CD pipelines, payment providers, messaging systems, etc.).

### Installation

`WebhookTriggerServer` is included in `@f8synapse/nodes-core`. Express is a production dependency — no additional install required.

### API

```typescript
import { WebhookTriggerServer } from '@f8synapse/nodes-core';
```

**Constructor**

```typescript
const server = new WebhookTriggerServer({ eventBus, port? });
```

| Option | Type | Required | Description |
|--------|------|----------|-------------|
| `eventBus` | `IEventBus` | Yes | Event bus instance to publish webhook events to |
| `port` | `number` | No | Default port for `start()` (default: `3100`) |

**Properties and Methods**

| Member | Type | Description |
|--------|------|-------------|
| `app` | `Express` | Exposed Express app — use with supertest for testing or `http.createServer()` |
| `start(port?)` | `(port?: number) => Promise<void>` | Binds the server to a port (default: `3100`) |

**Route: `POST /webhook/:workflowId`**

| Status | Body | Condition |
|--------|------|-----------|
| `202` | `{ accepted: true, workflowId }` | Event published successfully |
| `405` | `{ error: "Method not allowed. Use POST." }` | Non-POST request |
| `500` | `{ error: "..." }` | `eventBus.publish` threw |

On success, the server publishes event `webhook.triggered` with payload `{ workflowId, payload: <request body> }` to the event bus.

### Example: Receive Webhooks and Execute Workflows

```typescript
import { WebhookTriggerServer } from '@f8synapse/nodes-core';
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
import { workflow } from '@f8synapse/sdk';

// Create engine (eventBus is available via engine internals)
const engine = createWorkflowEngine({ tenantId: 'my-tenant' }, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Use a simple in-memory event bus implementation
const eventBus = {
  publish: async (event: string, data: unknown) => {
    if (event === 'webhook.triggered') {
      const { workflowId, payload } = data as { workflowId: string; payload: unknown };
      console.log(`Webhook received for workflow: ${workflowId}`, payload);

      // Look up and execute the requested workflow
      const result = await engine.executeWorkflow(
        myWorkflowRegistry[workflowId],
        payload as Record<string, unknown>,
      );
      console.log('Execution status:', result.status);
    }
  },
  subscribe: (_event: string, _handler: unknown) => {},
};

const myWorkflowRegistry: Record<string, ReturnType<typeof workflow.prototype.build>> = {
  'order-processor': workflow('order-processor')
    .node('process', 'log', { level: 'info', message: 'Processing order...' })
    .node('done', 'end', { success: true })
    .build(),
};

// Create and start the webhook server on port 3100
const server = new WebhookTriggerServer({ eventBus });
await server.start(3100);
console.log('Webhook server listening on http://localhost:3100');
console.log('Trigger: POST /webhook/order-processor');

// Test with: curl -X POST http://localhost:3100/webhook/order-processor \
//   -H "Content-Type: application/json" \
//   -d '{"orderId": "order-123"}'
```

### Testing with Supertest

The `app` property lets you test the webhook handler without binding to a real port:

```typescript
import request from 'supertest';
import { WebhookTriggerServer } from '@f8synapse/nodes-core';

const published: unknown[] = [];
const eventBus = {
  publish: async (event: string, data: unknown) => { published.push({ event, data }); },
  subscribe: () => {},
};

const server = new WebhookTriggerServer({ eventBus });

const res = await request(server.app)
  .post('/webhook/my-workflow')
  .send({ key: 'value' });

// res.status === 202
// published[0] === { event: 'webhook.triggered', data: { workflowId: 'my-workflow', payload: { key: 'value' } } }
```

### Notes

- Non-POST methods to `/webhook/:workflowId` return `405 Method Not Allowed`.
- If `eventBus.publish` throws, the server returns `500` — no uncaught rejections.
- `server.app` is a standard Express instance — attach additional middleware before calling `start()` if needed.

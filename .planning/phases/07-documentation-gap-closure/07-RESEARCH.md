# Phase 7: Documentation Gap Closure - Research

**Researched:** 2026-02-22
**Domain:** Markdown documentation, README corrections, API surface discoverability, codebase archaeology
**Confidence:** HIGH — all findings derived directly from reading live source files; no external library research needed

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| DOC-01 | Root README with what it is, install, 10-line example, architecture diagram | README.md exists but Quick Example uses two non-existent export names. Fix two import lines and update the Packages table (6 → 9 packages). No content rewrite needed. |
| DOC-03 | Node Reference docs for all node types with config schema and example workflow JSON | `docs/node-reference.md` covers 22/25 node types. Three node types added in Phases 3–5 have zero documentation: `mcp_tool`, `a2a_agent`, `wait_for_approval`. Config schemas and node behavior sourced directly from TypeScript source (prior decision [02-05]). |
| DX-01 | Fluent builder API in `@f8synapse/sdk` is discoverable through docs and examples | `WorkflowBuilder` and `workflow()` factory exist and work correctly in `@f8synapse/sdk`. Zero documentation or examples reference them. Two fixes: add a section to an existing doc and add an example file. |
| OBS-02 | `initializeOtlpTracing()` is discoverable through docs and examples | `initializeOtlpTracing()` is exported from `@f8synapse/engine` and works. Zero documentation or examples show how to call it. One new example file + one doc section needed. |
| TRG-01 | `NodeCronScheduler` documented with setup examples | Exported from `@f8synapse/nodes-core`. Zero documentation. One doc section needed. |
| TRG-02 | `WebhookTriggerServer` documented with setup examples | Exported from `@f8synapse/nodes-core`. Zero documentation. One doc section needed. |
</phase_requirements>

---

## Summary

Phase 7 is a documentation-only phase. There is no new code to write. The engine's features all exist and work — the gaps are purely in what developers can discover by reading docs and examples.

The audit identified four unsatisfied/partial requirements (DOC-01, DOC-03, DX-01, OBS-02) and two discoverability failures (TRG-01, TRG-02). All six map to the same root cause: documentation was written at Phase 2 and never updated after Phases 3, 4, and 5 added new features. The scope is precisely bounded: fix two wrong import names in README.md and `docs/getting-started.md`, add three node type entries to `docs/node-reference.md`, add one builder + OTel + triggers section to an existing doc (or a new `docs/advanced-features.md`), and add two new example files (one for the fluent builder, one for OTel).

The only judgment call in this phase is whether to add a new `docs/advanced-features.md` file or extend one of the four existing docs. Given that the fluent builder (DX-01), OTel setup (OBS-02), and triggers (TRG-01, TRG-02) are thematically distinct from the existing guides, a single new `docs/advanced-features.md` is the cleanest structure — it avoids bloating the getting-started guide and keeps the node reference focused on per-node config schemas.

**Primary recommendation:** Fix first (README.md and getting-started.md wrong imports), then add (node-reference.md three new entries), then create (docs/advanced-features.md + two example files). Three focused plans in one wave, no dependencies between them.

---

## Standard Stack

### Core

This phase uses no libraries. All work is editing Markdown files and adding TypeScript example files. The TypeScript examples follow the pattern already established in `examples/01-hello-world.ts` through `examples/07-checkpoint-resume.ts`.

### Supporting

| Tool | Purpose | Why Standard |
|------|---------|--------------|
| TypeScript source as authoritative schema | All node config schemas must match TypeScript interface definitions | Prior decision [02-05]: no invented parameters |
| Existing examples as style template | New example files must match the existing `examples/` structure and `tsconfig.json` | Consistency; examples run via `npx tsx --tsconfig examples/tsconfig.json` |

---

## Architecture Patterns

### What Exists (Do Not Reconstruct)

The documentation ecosystem at the start of Phase 7:

```
README.md                          — Root README (exists, has 2 wrong imports, missing 3 packages)
docs/
  getting-started.md               — Install + first workflow (exists, has 3 wrong imports)
  node-reference.md                — All node types (exists, covers 22/25)
  multi-tenant-setup.md            — Tenant isolation guide (exists, complete)
  ai-provider-configuration.md     — AI provider setup (exists, complete)
examples/
  01-hello-world.ts                — Minimal workflow (exists, correct imports)
  02-http-integration.ts           — HTTP node (exists)
  03-ai-generation.ts              — AI completion (exists)
  04-conditional-routing.ts        — Conditional node (exists)
  05-multi-agent.ts                — Agent with tools (exists)
  06-parallel-execution.ts         — Parallel branches (exists)
  07-checkpoint-resume.ts          — Checkpoint/resume (exists)
  README.md                        — Examples index (exists)
  tsconfig.json                    — tsx-compatible tsconfig (exists)
```

### What Phase 7 Adds

```
README.md                          — Fix wrong imports + update packages table
docs/
  getting-started.md               — Fix wrong imports (3 occurrences)
  node-reference.md                — Add mcp_tool, a2a_agent, wait_for_approval sections
  advanced-features.md             — NEW: builder, OTel, triggers (DX-01, OBS-02, TRG-01, TRG-02)
examples/
  08-fluent-builder.ts             — NEW: WorkflowBuilder API example
  09-otel-tracing.ts               — NEW: initializeOtlpTracing() example
  README.md                        — Update to include examples 08 and 09
```

### Pattern: Node Reference Entry Structure

Every entry in `docs/node-reference.md` follows this pattern (from existing entries):

```markdown
### NodeTypeName — type: `type_string`

One-sentence description.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `field` | `type` | Yes/No | Description |

**Example:**

```json
{
  "node-id": {
    "id": "node-id",
    "type": "type_string",
    "config": { ... },
    "next": "next-node"
  }
}
```

**Notes:** Optional additional context.

---
```

All three missing nodes must follow this exact structure. Config schemas are sourced from their TypeScript interfaces in source.

### Pattern: Example File Structure

Every `examples/` file follows this pattern (from `examples/01-hello-world.ts`):

```typescript
/**
 * Example NN — Title
 *
 * One-sentence description.
 * Second sentence about what concept is demonstrated.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/NN-name.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 *   [any env vars needed]
 */

import { ... } from '@f8synapse/engine';
import { ... } from '@f8synapse/nodes-core';

// ... setup ...

async function main() {
  // ... core logic ...
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Node config schemas | Inventing or guessing parameter names | Read the TypeScript source interface directly | Prior decision [02-05] — schemas must match source |
| Working example code | Writing from memory | Copy and adapt existing `examples/01-hello-world.ts` skeleton | Ensures correct import paths, storage config, and engine setup |

---

## Common Pitfalls

### Pitfall 1: Wrong Import Names (The Core Problem)

**What goes wrong:** `README.md` and `docs/getting-started.md` reference `MemoryStore` (does not exist) and `createNodeRegistry` (does not exist). A developer who copies either document hits a runtime import error on line 1.

**Root cause:** Phase 2 docs were written before Phase 5 renamed/moved the exports. The correct exports are:
- `MemoryExecutionStore` from `@f8synapse/adapter-memory` (not `MemoryStore`)
- `createConfiguredNodeRegistry` from `@f8synapse/nodes-core` (not `createNodeRegistry`)

**How to avoid:** Verify every import in every doc by checking the actual `index.ts` of the relevant package before committing. Do not trust existing doc content — verify against source.

**All occurrences to fix:**
- `README.md` line ~31: `MemoryStore` → `MemoryExecutionStore`, `createNodeRegistry` → `createConfiguredNodeRegistry`
- `README.md` Quick Example also uses `store: new MemoryStore()` → fix to `store: new MemoryExecutionStore()` or switch to `storage: { provider: 'memory' }` (the approach `examples/01-hello-world.ts` uses, which avoids importing adapter-memory entirely)
- `docs/getting-started.md` has 3 occurrences at lines ~31, ~112, and ~194

**Warning signs:** Any doc that says `MemoryStore` or `createNodeRegistry` is wrong.

### Pitfall 2: Missing Packages in README Table

**What goes wrong:** README.md Packages table lists 6 packages, missing `@f8synapse/nodes-mcp`, `@f8synapse/nodes-a2a`, and `@f8synapse/adapter-postgres` — all three added in Phases 3–5 and all at version `0.1.0`.

**How to avoid:** Count published packages at `/packages/` (9 total) and match the Packages table count.

### Pitfall 3: Wrong Node Count in Node Reference Header

**What goes wrong:** `docs/node-reference.md` header says "Complete reference for all 22 node types" and the header note says `@f8synapse/nodes-core` has 17 types and `@f8synapse/nodes-ai` has 5 types. After adding 3 new entries, these counts must be updated. `mcp_tool` and `a2a_agent` are in separate packages (`@f8synapse/nodes-mcp` and `@f8synapse/nodes-a2a`), and `wait_for_approval` is in `@f8synapse/nodes-core`.

**Updated counts after Phase 7:**
- Total: 25 node types (was 22)
- `@f8synapse/nodes-core`: 18 node types (was 17; adds `wait_for_approval`)
- `@f8synapse/nodes-ai`: 5 node types (unchanged)
- `@f8synapse/nodes-mcp`: 1 node type (`mcp_tool`) — new package entry
- `@f8synapse/nodes-a2a`: 1 node type (`a2a_agent`) — new package entry

**How to avoid:** Update both the count in the header and add a third package bullet point.

### Pitfall 4: Inventing MCP/A2A Node Config Parameters

**What goes wrong:** Writing config schemas from memory rather than from source, resulting in incorrect field names or types.

**How to avoid:** Read the TypeScript interface directly before writing any node reference entry.

**Verified config schemas (from source):**

**`mcp_tool` — `McpToolConfig` in `packages/nodes-mcp/src/McpToolNode.ts`:**
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `serverName` | `string` | Yes | Pool key and tool name prefix (e.g. `"filesystem"`) |
| `command` | `string` | Yes | Executable to spawn the MCP server (e.g. `"npx"`) |
| `args` | `string[]` | Yes | Arguments for the subprocess |
| `env` | `Record<string, string>` | No | Environment variables for the subprocess |
| `toolName` | `string` | Yes | Prefixed tool name: `"serverName__rawToolName"` |
| `toolArgs` | `Record<string, unknown>` | No | Arguments to pass to the tool |

**Requires:** `tenantContext.mcp` must be a `McpClientManager` instance from `@f8synapse/nodes-mcp`.

**`a2a_agent` — `A2AAgentNodeConfig` in `packages/nodes-a2a/src/A2AAgentNode.ts`:**
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `agentBaseUrl` | `string` | Yes | Base URL of the remote A2A agent |
| `messageText` | `string` | Yes | Text message to send to the remote agent |

**Requires:** `tenantContext.a2a` must be an `A2AClientManager` instance from `@f8synapse/nodes-a2a`.

**`wait_for_approval` — `WaitForApprovalConfig` in `packages/nodes-core/src/nodes/workflow/WaitForApprovalNode.ts`:**
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `prompt` | `string` | No | Human-readable description of what needs to be approved |
| `timeoutMs` | `number` | No | Optional timeout in ms (informational only; not enforced by node) |

**Behavior:** Returns `{ approvalToken: string, waiting: true, prompt: string }`. The `waiting: true` signal causes the `ExecutionOrchestrator` to set `execution.status = 'paused'`. Resume is via `engine.resumeFromCheckpoint()`. Publishes `approval.requested` event to `tenantContext.eventBus`.

### Pitfall 5: OTel Example Without Required Peer Deps Listed

**What goes wrong:** An OTel example that doesn't tell the reader what to install will fail with confusing "Cannot find module" errors.

**Required peer packages for `initializeOtlpTracing()`:**
```bash
npm install @opentelemetry/sdk-node @opentelemetry/exporter-trace-otlp-proto @opentelemetry/resources @opentelemetry/semantic-conventions
```

The function uses dynamic `import()` for all four — they are peer dependencies, not bundled. Each missing package produces a clear error message from the engine (e.g. "Missing peer dependency @opentelemetry/sdk-node. Install it with: npm install @opentelemetry/sdk-node"). The example must install all four.

### Pitfall 6: NodeCronScheduler + WebhookTriggerServer Are Not Node Types

**What goes wrong:** Treating triggers as node types and documenting them in `docs/node-reference.md`.

**Reality:** `NodeCronScheduler` and `WebhookTriggerServer` are standalone TypeScript classes that live alongside the engine, not workflow nodes. They belong in the advanced-features doc or a dedicated triggers section, not in node-reference.md.

**`NodeCronScheduler` API (from source):**
- `schedule(jobId: string, cronExpression: string, handler: () => Promise<void>): Promise<void>` — upsert semantics
- `cancel(jobId: string): Promise<void>` — idempotent
- `destroy(): void` — stop all jobs on shutdown

**`WebhookTriggerServer` API (from source):**
- `constructor({ eventBus: IEventBus, port?: number })`
- `app: Express` — exposed for supertest or `http.createServer()`
- `start(port?: number): Promise<void>` — binds to port (default 3100)
- Route: `POST /webhook/:workflowId` → publishes `webhook.triggered` event with `{ workflowId, payload }` to `eventBus`
- Returns `202 { accepted: true, workflowId }` on success
- Returns `405` for non-POST methods

---

## Code Examples

Verified patterns from live source files:

### Correct Engine Setup (no wrong imports)

```typescript
// Source: packages/engine/src/engine/factory.ts + examples/01-hello-world.ts
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const engine = createWorkflowEngine(
  { tenantId: 'my-tenant' },
  {
    nodeRegistry: createConfiguredNodeRegistry(),
    storage: { provider: 'memory' },  // no adapter-memory import needed
  }
);
```

Alternatively, with explicit store:

```typescript
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
import { MemoryExecutionStore } from '@f8synapse/adapter-memory';

const engine = createWorkflowEngine(
  { tenantId: 'my-tenant' },
  {
    nodeRegistry: createConfiguredNodeRegistry(),
    store: new MemoryExecutionStore(),
  }
);
```

### Fluent Builder

```typescript
// Source: packages/sdk/src/builder/WorkflowBuilder.ts
import { workflow } from '@f8synapse/sdk';

const def = workflow('my-flow')
  .variables({ apiKey: 'abc' })
  .node('fetch', 'http_request', { url: 'https://api.example.com/data' })
  .node('process', 'code', { code: 'return { count: input.data.length };' })
  .node('done', 'end', { success: true })
  .build();

// def is a WorkflowDefinitionV2 — pass directly to engine.executeWorkflow()
```

Note: `.then(nextId)` overrides the auto-chain for branching workflows. `.node()` auto-chains sequentially by default.

### OTel Tracing Setup

```typescript
// Source: packages/engine/src/observability/tracing/OtlpExporter.ts
import { initializeOtlpTracing } from '@f8synapse/engine';

const sdk = await initializeOtlpTracing({
  endpoint: 'https://api.honeycomb.io',       // or 'http://localhost:4318' for local collector
  serviceName: 'my-app',
  environment: 'production',
  headers: { 'x-honeycomb-team': process.env.HONEYCOMB_API_KEY! },
});

// ... run your app, execute workflows ...

// On process exit:
process.on('SIGTERM', async () => {
  await sdk.shutdown();
  process.exit(0);
});
```

For Datadog: endpoint is `https://trace.agent.datadoghq.com` (or the local agent).
For Grafana Cloud: endpoint is the OTLP endpoint from your Grafana Cloud instance.

### NodeCronScheduler Setup

```typescript
// Source: packages/nodes-core/src/triggers/NodeCronScheduler.ts
import { NodeCronScheduler } from '@f8synapse/nodes-core';

const scheduler = new NodeCronScheduler();

await scheduler.schedule('daily-report', '0 9 * * *', async () => {
  const result = await engine.executeWorkflow(reportWorkflow, {});
  console.log('Daily report completed:', result.status);
});

// Cancel a job
await scheduler.cancel('daily-report');

// On shutdown
scheduler.destroy();
```

### WebhookTriggerServer Setup

```typescript
// Source: packages/nodes-core/src/triggers/WebhookTriggerServer.ts
import { WebhookTriggerServer } from '@f8synapse/nodes-core';

// Create a simple in-memory event bus or use the engine's built-in one
const server = new WebhookTriggerServer({ eventBus: myEventBus, port: 3100 });

// Subscribe to webhook events
myEventBus.subscribe('webhook.triggered', async ({ workflowId, payload }) => {
  const result = await engine.executeWorkflow(workflowsByName[workflowId], payload);
  console.log(`Workflow ${workflowId} completed:`, result.status);
});

await server.start(); // binds to port 3100
// POST http://localhost:3100/webhook/my-workflow-id → triggers execution
```

---

## State of the Art

| Old State (Phase 2) | Current State (Phase 7) | What Changed |
|---------------------|-------------------------|--------------|
| 22 node types documented | 25 node types exist (3 undocumented) | Phases 3, 4, 5 added mcp_tool, a2a_agent, wait_for_approval |
| README Quick Example uses MemoryStore + createNodeRegistry | Correct names: MemoryExecutionStore + createConfiguredNodeRegistry | Phase 5 renamed/moved exports |
| No builder docs or examples | WorkflowBuilder exists in @f8synapse/sdk | Phase 5 added WorkflowBuilder |
| No OTel docs or examples | initializeOtlpTracing() exported from engine | Phase 5 added OTel integration |
| No trigger docs or examples | NodeCronScheduler + WebhookTriggerServer exported from nodes-core | Phase 5 added triggers |

---

## Open Questions

1. **README Quick Example: use `storage: { provider: 'memory' }` or `store: new MemoryExecutionStore()`?**
   - What we know: `examples/01-hello-world.ts` uses `storage: { provider: 'memory' }` (no adapter-memory import needed). The getting-started guide uses `store: new MemoryStore()` (wrong import name). Both patterns are supported by `EngineFactoryConfig`.
   - What's unclear: Which is more beginner-friendly — fewer imports (storage config) or more explicit (MemoryExecutionStore).
   - Recommendation: Use `storage: { provider: 'memory' }` in the README Quick Example to keep the example at 10 lines with minimal imports. Fix getting-started to use `store: new MemoryExecutionStore()` since it already teaches explicit adapter construction. This follows the examples precedent.

2. **`advanced-features.md` (new file) vs extending `getting-started.md`?**
   - What we know: getting-started.md is already long and is a tutorial flow. Fluent builder, OTel, triggers are advanced/optional features.
   - What's unclear: Whether the user prefers a dedicated doc or extending existing docs.
   - Recommendation: Create `docs/advanced-features.md` as a single file covering all four features (DX-01, OBS-02, TRG-01, TRG-02). Update the README Docs table to include it. This is the cleanest approach since all four features are "after you have basics working."

3. **Should `wait_for_approval` go in `@f8synapse/nodes-core` section of node-reference.md header?**
   - What we know: `WaitForApprovalNode` is already in `packages/nodes-core/src/nodes/workflow/WaitForApprovalNode.ts` and already registered in `createConfiguredNodeRegistry()`. It belongs in nodes-core.
   - Recommendation: Yes, update the nodes-core count from 17 → 18. `mcp_tool` and `a2a_agent` each get a new package bullet point.

---

## Sources

### Primary (HIGH confidence)

All findings verified by reading live source files directly:

- `packages/adapter-memory/src/index.ts` — confirms `MemoryExecutionStore` is the correct export (not `MemoryStore`)
- `packages/nodes-core/src/index.ts` — confirms `createConfiguredNodeRegistry` (not `createNodeRegistry`), exports `NodeCronScheduler` and `WebhookTriggerServer`
- `packages/nodes-mcp/src/McpToolNode.ts` — `McpToolConfig` interface (authoritative config schema for `mcp_tool`)
- `packages/nodes-a2a/src/A2AAgentNode.ts` — `A2AAgentNodeConfig` interface (authoritative config schema for `a2a_agent`)
- `packages/nodes-core/src/nodes/workflow/WaitForApprovalNode.ts` — `WaitForApprovalConfig` interface (authoritative config schema for `wait_for_approval`)
- `packages/nodes-core/src/triggers/NodeCronScheduler.ts` — full API surface
- `packages/nodes-core/src/triggers/WebhookTriggerServer.ts` — full API surface, `WebhookTriggerOptions` interface
- `packages/engine/src/observability/tracing/OtlpExporter.ts` — `OtlpTracingConfig` interface, `initializeOtlpTracing()` signature, peer dependency list
- `packages/sdk/src/builder/WorkflowBuilder.ts` — full builder API: `workflow()`, `.name()`, `.variables()`, `.node()`, `.then()`, `.build()`
- `packages/engine/src/engine/types.ts` — `EngineFactoryConfig` interface (confirms `storage` and `store` field names)
- `examples/01-hello-world.ts` — correct import patterns and engine setup template
- `docs/node-reference.md` — current state: 22 types documented, structure to follow for new entries
- `docs/getting-started.md` — 3 occurrences of wrong imports at lines ~31, ~112, ~194
- `README.md` — wrong imports in Quick Example, missing 3 packages in Packages table
- `.planning/v1.0-MILESTONE-AUDIT.md` — authoritative source of gap descriptions

---

## Metadata

**Confidence breakdown:**
- Wrong imports to fix: HIGH — verified by reading both docs and package exports directly
- Node config schemas for 3 missing nodes: HIGH — copied directly from TypeScript interfaces
- Trigger API signatures: HIGH — read from source files
- OTel peer dependency list: HIGH — read from OtlpExporter.ts error messages and dynamic imports
- Architecture recommendation (advanced-features.md): MEDIUM — judgment call, no wrong answer

**Research date:** 2026-02-22
**Valid until:** End of Phase 7 implementation (docs are stable; no external dependencies involved)

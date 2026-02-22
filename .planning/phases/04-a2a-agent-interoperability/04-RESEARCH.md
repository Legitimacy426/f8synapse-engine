# Phase 4: A2A Agent Interoperability - Research

**Researched:** 2026-02-22
**Domain:** Agent2Agent (A2A) Protocol v0.3 — inbound task server, outbound delegation node, Agent Card signing, durable task state
**Confidence:** HIGH (SDK API verified via direct npm package inspection of @a2a-js/sdk@0.3.10; spec verified via official a2a-protocol.org; codebase analysis direct)

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| A2A-01 | Engine publishes A2A Agent Card at `/.well-known/agent.json` per tenant | **BREAKING NOTE**: v0.3 changed this path to `/.well-known/agent-card.json`. The SDK constant `AGENT_CARD_PATH = ".well-known/agent-card.json"` confirms this. Plan must clarify if `agent.json` is intentional or a typo in the requirement. Recommend serving both paths for backward compatibility during stabilization. |
| A2A-02 | A2A TaskManager handles inbound task lifecycle (send, get, cancel, streaming) | `DefaultRequestHandler` + `TaskStore` interface from `@a2a-js/sdk` covers all four operations. `sendMessage`, `sendMessageStream`, `getTask`, `cancelTask` are all defined on `A2ARequestHandler`. Express middleware `jsonRpcHandler`, `restHandler` mount the transport. |
| A2A-03 | A2AAgentNode delegates workflow steps to remote A2A-compatible agents | `ClientFactory` + `createFromUrl()` + `client.sendMessage()` in `@a2a-js/sdk/client` provides the outbound path. Node discovers agent via Agent Card, sends a message, awaits `Task` or `Message` result. Pattern mirrors `McpToolNode` in `nodes-mcp`. |
| A2A-04 | A2A task state stored durably via StorageManager (survives server restarts) | `TaskStore` interface (`save(task)`, `load(taskId)`) is the SDK's persistence abstraction. `InMemoryTaskStore` is the built-in. A custom `StorageManagerTaskStore` adapter wraps the engine's existing `StorageManager`/`IExecutionStore` — no new persistence primitives needed. |
| A2A-05 | A2A Agent Cards signed to prevent spoofing | `AgentCard.signatures?: AgentCardSignature[]` is the v0.3 SDK type. Each `AgentCardSignature` has `protected` (Base64url JWS header) and `signature` (Base64url). The SDK does NOT include signing helpers — caller must implement JWS signing via `jose@^6.x` (native WebCrypto, zero deps, MIT). The `jose` npm package's `GeneralSign` / `flattenedSign` API handles this. |
| A2A-06 | All A2A task inputs validated with Zod schemas to prevent prompt injection | A2A message `parts` are untyped by the SDK — validation must happen inside `AgentExecutor.execute()` before any LLM or workflow invocation. Zod is already at `^4.3.5` in the monorepo. The pattern: parse `requestContext.userMessage.parts` through a Zod schema; return an error `TaskStatusUpdateEvent` if validation fails. |
</phase_requirements>

---

## Summary

Phase 4 adds A2A protocol support as a two-sided capability: the engine becomes an **inbound A2A server** (accepting tasks from external agents) and an **outbound A2A client** (delegating sub-tasks to remote A2A-compatible agents as a workflow node). The official `@a2a-js/sdk@0.3.10` (Apache 2.0, 1 dep: `uuid`) is the only production SDK option. It provides all the protocol machinery — the implementation work is integration plumbing, not protocol implementation.

The recommended package layout mirrors Phase 3: a new `packages/nodes-a2a` package takes `@a2a-js/sdk` and `express` as direct dependencies, contains the `A2AServer`, `A2AAgentNode`, Agent Card signing utilities, and the `StorageManagerTaskStore` adapter. The engine core does NOT depend on `@a2a-js/sdk`. The `TenantContext` pattern established in Phase 3 (optional interface fields, no SDK imports in engine) is extended with an optional `a2a` field.

The most significant open technical question is Agent Card signing (A2A-05): the SDK provides the `AgentCardSignature` type structure but no signing API. The `jose` library (the ecosystem-standard JWS/JWT library for Node.js) must be used to produce RFC 7515 JWS signatures, with the Agent Card payload canonicalized via JCS (RFC 8785) before signing. This is novel territory — the plan must include a dedicated investigation task (04-01 already planned) to confirm the exact signing flow before implementation.

**Primary recommendation:** Create `packages/nodes-a2a` following the `nodes-mcp` template. Use `@a2a-js/sdk`'s `DefaultRequestHandler` + `agentCardHandler` + `jsonRpcHandler` for inbound. Use `ClientFactory.createFromUrl()` for outbound delegation in `A2AAgentNode`. Implement `StorageManagerTaskStore` wrapping the existing `StorageManager` for A2A-04. Use `jose` for JWS agent card signing.

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@a2a-js/sdk` | `^0.3.10` (latest as of 2026-02-22; released 2 weeks prior by Google) | A2A server (`DefaultRequestHandler`, `AgentExecutor`, `TaskStore`, SSE streaming), A2A client (`ClientFactory`, `JsonRpcTransport`), Agent Card types | Official SDK from a2aproject/Google; only production option. Apache 2.0. |
| `express` | `^4.21.2` | HTTP server for Agent Card endpoint, JSON-RPC handler, REST handler | Peer dependency of `@a2a-js/sdk/server/express`; the SDK's Express integration provides `agentCardHandler`, `jsonRpcHandler`, `restHandler` out of the box |
| `jose` | `^6.1.3` | JWS signing and verification for Agent Card signatures (A2A-05) | Industry-standard JOSE library; zero deps; works with Node.js WebCrypto; required because `@a2a-js/sdk` provides the `AgentCardSignature` type but no signing implementation |
| `zod` | `^4.3.5` (already in monorepo) | Input validation schema for A2A task message parts (A2A-06) | Already present; the standard validation library across the monorepo |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `uuid` | transitive via `@a2a-js/sdk` | Task ID and message ID generation | Already brought in by the SDK; import from `@a2a-js/sdk` re-exports or use directly |
| `@types/express` | devDependency | TypeScript types for Express | Required when writing the Express server setup |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `@a2a-js/sdk` | `@dexwox-labs/a2a-node` (community SDK) | Community SDK lacks provenance, smaller maintenance team; use official a2aproject SDK |
| `express` for A2A server | Hono, Fastify | SDK's `agentCardHandler` / `jsonRpcHandler` are Express middleware — using a different framework requires reimplementing the transport layer wiring |
| `jose` for signing | `node:crypto` directly | `node:crypto` can produce JWS but requires manual base64url encoding, header construction; `jose` handles all of this per RFC 7515 correctly |
| Custom JCS implementation | `canonicalize` npm package | `canonicalize` (RFC 8785 JCS) is available if needed; `jose` itself does not do JCS — the payload must be canonicalized before being passed to `jose` |

**Installation (in new `packages/nodes-a2a`):**
```bash
pnpm add @a2a-js/sdk express jose
pnpm add -D @types/express
```

---

## Architecture Patterns

### Recommended Project Structure

```
packages/nodes-a2a/
├── src/
│   ├── index.ts                        # Public API — exports all public types and register function
│   ├── A2AServer.ts                    # Express + DefaultRequestHandler + agentCardHandler + jsonRpcHandler
│   ├── A2AAgentNode.ts                 # INodeImplementation for outbound A2A delegation (type: a2a_agent)
│   ├── StorageManagerTaskStore.ts      # TaskStore adapter wrapping engine StorageManager
│   ├── AgentCardSigner.ts              # JWS signing / verification for Agent Cards using jose
│   ├── WorkflowAgentExecutor.ts        # AgentExecutor that routes to WorkflowEngine
│   └── __tests__/
│       ├── A2AServer.test.ts
│       ├── A2AAgentNode.test.ts
│       ├── StorageManagerTaskStore.test.ts
│       └── AgentCardSigner.test.ts
├── package.json                        # deps: @a2a-js/sdk, express, jose, zod; peerDep: @f8synapse/engine
├── tsconfig.json
└── tsdown.config.ts                    # Same as nodes-mcp
```

### Pattern 1: A2AServer — Inbound Task Lifecycle (A2A-01, A2A-02, A2A-04)

**What:** Instantiates `DefaultRequestHandler` (from `@a2a-js/sdk/server`) with a custom `TaskStore` and `AgentExecutor`, then mounts the Express handlers for Agent Card, JSON-RPC, and REST endpoints.

**When to use:** Called once at engine startup per tenant (or per application). The express app is the HTTP boundary.

**Example:**
```typescript
// Source: @a2a-js/sdk@0.3.10 dist/server/express/index.d.ts + dist/server/index.d.ts (verified)
import express from 'express';
import {
  DefaultRequestHandler,
  InMemoryTaskStore,
} from '@a2a-js/sdk/server';
import {
  agentCardHandler,
  jsonRpcHandler,
  restHandler,
  UserBuilder,
} from '@a2a-js/sdk/server/express';
import type { AgentCard } from '@a2a-js/sdk';
import { StorageManagerTaskStore } from './StorageManagerTaskStore';
import { WorkflowAgentExecutor } from './WorkflowAgentExecutor';
import type { WorkflowEngine } from '@f8synapse/engine';

export interface A2AServerOptions {
  port: number;
  agentCard: AgentCard;
  engine: WorkflowEngine;
  taskStore?: import('@a2a-js/sdk/server').TaskStore;
}

export async function startA2AServer(options: A2AServerOptions): Promise<void> {
  const taskStore = options.taskStore ?? new InMemoryTaskStore();
  const executor = new WorkflowAgentExecutor(options.engine);

  const requestHandler = new DefaultRequestHandler(
    options.agentCard,
    taskStore,
    executor,
  );

  const app = express();
  app.use(express.json());

  // Agent Card at the well-known path (v0.3: agent-card.json)
  // Also serve at legacy agent.json for backward compatibility with v0.2 clients
  app.get('/.well-known/agent-card.json', agentCardHandler({ agentCardProvider: requestHandler }));
  app.get('/.well-known/agent.json', agentCardHandler({ agentCardProvider: requestHandler }));

  // JSON-RPC transport (primary for Claude/A2A clients)
  app.use('/a2a/jsonrpc', jsonRpcHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }));

  // REST transport (alternative)
  app.use('/a2a/rest', restHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }));

  app.listen(options.port, () => {
    console.error(`A2A server listening on port ${options.port}`);
  });
}
```

### Pattern 2: AgentExecutor — Routing Inbound Tasks to WorkflowEngine (A2A-02, A2A-06)

**What:** Implements the `AgentExecutor` interface. The `execute()` method is the entry point for inbound A2A tasks. It validates message parts with Zod (A2A-06), then delegates to `WorkflowEngine.executeWorkflow()`.

**Example:**
```typescript
// Source: @a2a-js/sdk@0.3.10 dist/server/index.d.ts (verified)
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import type { AgentExecutor, ExecutionEventBus, RequestContext } from '@a2a-js/sdk/server';
import type { WorkflowEngine } from '@f8synapse/engine';

// Zod schema that validates inbound task message parts (A2A-06 prompt injection guard)
const taskInputSchema = z.object({
  workflowId: z.string().min(1).max(256),
  inputs: z.record(z.string(), z.unknown()).optional(),
});

export class WorkflowAgentExecutor implements AgentExecutor {
  constructor(private engine: WorkflowEngine) {}

  async execute(requestContext: RequestContext, eventBus: ExecutionEventBus): Promise<void> {
    // Extract structured input from the first text part
    const textPart = requestContext.userMessage.parts.find(p => p.kind === 'text');
    if (!textPart || textPart.kind !== 'text') {
      // Publish error status — eventBus.finished() closes the stream
      eventBus.publish({
        kind: 'status-update',
        taskId: requestContext.taskId,
        contextId: requestContext.contextId,
        status: { state: 'failed', message: { kind: 'message', messageId: uuidv4(), role: 'agent', parts: [{ kind: 'text', text: 'No text part in message' }] } },
        final: true,
      });
      eventBus.finished();
      return;
    }

    // A2A-06: Zod validation boundary — reject malformed/injection attempts before any execution
    let parsed: z.infer<typeof taskInputSchema>;
    try {
      parsed = taskInputSchema.parse(JSON.parse(textPart.text));
    } catch (err) {
      eventBus.publish({
        kind: 'status-update',
        taskId: requestContext.taskId,
        contextId: requestContext.contextId,
        status: { state: 'failed', message: { kind: 'message', messageId: uuidv4(), role: 'agent', parts: [{ kind: 'text', text: `Invalid input: ${err}` }] } },
        final: true,
      });
      eventBus.finished();
      return;
    }

    try {
      // Run the workflow — WorkflowEngine is the existing Phase 3-ready engine
      const result = await this.engine.executeWorkflow(/* workflow */{} as any, parsed.inputs ?? {});
      eventBus.publish({
        kind: 'status-update',
        taskId: requestContext.taskId,
        contextId: requestContext.contextId,
        status: { state: 'completed', message: { kind: 'message', messageId: uuidv4(), role: 'agent', parts: [{ kind: 'text', text: JSON.stringify(result) }] } },
        final: true,
      });
    } catch (err) {
      eventBus.publish({
        kind: 'status-update',
        taskId: requestContext.taskId,
        contextId: requestContext.contextId,
        status: { state: 'failed', message: { kind: 'message', messageId: uuidv4(), role: 'agent', parts: [{ kind: 'text', text: String(err) }] } },
        final: true,
      });
    }
    eventBus.finished();
  }

  async cancelTask(taskId: string, eventBus: ExecutionEventBus): Promise<void> {
    // Signal cancellation — implementation depends on WorkflowEngine cancellation support
    eventBus.publish({
      kind: 'status-update',
      taskId,
      contextId: taskId,
      status: { state: 'cancelled', message: { kind: 'message', messageId: uuidv4(), role: 'agent', parts: [{ kind: 'text', text: 'Task cancelled' }] } },
      final: true,
    });
    eventBus.finished();
  }
}
```

### Pattern 3: StorageManagerTaskStore — Durable Task State (A2A-04)

**What:** Implements the SDK's `TaskStore` interface (`save(task)`, `load(taskId)`) backed by the engine's existing `StorageManager` / `IExecutionStore`. This is the bridge that makes A2A task state survive restarts (A2A-04) using existing storage infrastructure.

**The key insight:** `StorageManager` stores `WorkflowExecution` objects keyed by executionId. For A2A tasks we store the serialized `Task` JSON in the `variables` field (or create a dedicated key prefix) — no new persistence primitives are needed.

**Example:**
```typescript
// Source: codebase analysis (packages/engine/src/persistence/StorageManager.ts) +
//         @a2a-js/sdk@0.3.10 dist/server/index.d.ts TaskStore interface (verified)
import type { TaskStore } from '@a2a-js/sdk/server';
import type { Task } from '@a2a-js/sdk';
import type { StorageManager } from '@f8synapse/engine';

const A2A_TASK_PREFIX = 'a2a_task__';

export class StorageManagerTaskStore implements TaskStore {
  constructor(private storageManager: StorageManager) {}

  async save(task: Task): Promise<void> {
    const store = await this.storageManager.getStore();
    // Store A2A Task as a workflow execution entry keyed with A2A prefix
    await store.save({
      id: `${A2A_TASK_PREFIX}${task.id}`,
      workflowId: 'a2a-task',
      status: 'completed',
      startTime: Date.now(),
      endTime: Date.now(),
      results: { task },
      variables: {},
      nodeResults: {},
    });
  }

  async load(taskId: string): Promise<Task | undefined> {
    const store = await this.storageManager.getStore();
    const entry = await store.get(`${A2A_TASK_PREFIX}${taskId}`);
    return (entry?.results?.task as Task | undefined);
  }
}
```

### Pattern 4: A2AAgentNode — Outbound A2A Delegation (A2A-03)

**What:** An `INodeImplementation` (type: `a2a_agent`) that uses `ClientFactory.createFromUrl()` to discover a remote A2A agent via its Agent Card, sends a `message/send` or streaming message, and returns the response as `NodeResult`. Mirrors the `McpToolNode` pattern.

**Example:**
```typescript
// Source: @a2a-js/sdk@0.3.10 dist/client/index.d.ts (verified)
import { ClientFactory } from '@a2a-js/sdk/client';
import { v4 as uuidv4 } from 'uuid';
import type { INodeImplementation, NodeContext, NodeResult, TenantContext } from '@f8synapse/engine';

export interface A2AAgentNodeConfig {
  /** Base URL of the remote A2A agent (e.g., 'https://agent.example.com') */
  agentBaseUrl: string;
  /** Message text to send to the remote agent */
  messageText: string;
  /** Optional: stream response (defaults to false) */
  streaming?: boolean;
}

export class A2AAgentNode implements INodeImplementation {
  readonly type = 'a2a_agent';

  async execute(
    config: Record<string, unknown>,
    _context: NodeContext,
    _tenantContext?: TenantContext,
  ): Promise<NodeResult> {
    const cfg = config as A2AAgentNodeConfig;

    try {
      const factory = new ClientFactory();
      const client = await factory.createFromUrl(cfg.agentBaseUrl);

      const response = await client.sendMessage({
        message: {
          messageId: uuidv4(),
          role: 'user',
          parts: [{ kind: 'text', text: cfg.messageText }],
          kind: 'message',
        },
      });

      return { success: true, data: response };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
```

### Pattern 5: Agent Card Signing with jose (A2A-05)

**What:** Signs the serialized Agent Card using JWS (RFC 7515) and attaches the signature to `AgentCard.signatures[]`. Recipients verify by re-canonicalizing the card and checking the signature. The SDK provides the `AgentCardSignature` type; `jose` provides the cryptographic primitives.

**Critical note:** The `@a2a-js/sdk` defines `AgentCardSignature` with `protected` (Base64url JWS header) and `signature` (Base64url value). The spec says the payload SHOULD be canonicalized via JCS (RFC 8785) before signing. The `canonicalize` npm package implements RFC 8785 JCS for JavaScript.

```typescript
// Source: jose@6.1.3 npm + @a2a-js/sdk@0.3.10 AgentCardSignature type (verified types; signing flow is LOW-MEDIUM confidence pending 04-01 inspection)
import { FlattenedSign, flattenedVerify, importPKCS8, importSPKI } from 'jose';
import canonicalize from 'canonicalize'; // RFC 8785 JCS
import type { AgentCard, AgentCardSignature } from '@a2a-js/sdk';

export async function signAgentCard(
  card: AgentCard,
  privateKeyPem: string,
  keyId: string,
): Promise<AgentCard> {
  // Strip existing signatures before canonicalization to avoid circular dependency
  const { signatures: _sigs, ...cardWithoutSigs } = card;
  const canonicalJson = canonicalize(cardWithoutSigs);
  if (!canonicalJson) throw new Error('Failed to canonicalize AgentCard');

  const privateKey = await importPKCS8(privateKeyPem, 'ES256');
  const payload = new TextEncoder().encode(canonicalJson);

  const jws = await new FlattenedSign(payload)
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .sign(privateKey);

  const signature: AgentCardSignature = {
    protected: jws.protected,
    signature: jws.signature,
  };

  return { ...card, signatures: [...(card.signatures ?? []), signature] };
}

export async function verifyAgentCard(
  card: AgentCard,
  publicKeyPem: string,
): Promise<boolean> {
  if (!card.signatures?.length) return false;
  const { signatures, ...cardWithoutSigs } = card;
  const canonicalJson = canonicalize(cardWithoutSigs);
  if (!canonicalJson) return false;

  const publicKey = await importSPKI(publicKeyPem, 'ES256');
  for (const sig of signatures) {
    try {
      await flattenedVerify(
        { protected: sig.protected, signature: sig.signature, payload: Buffer.from(canonicalJson).toString('base64url') },
        publicKey,
      );
      return true;
    } catch { /* try next signature */ }
  }
  return false;
}
```

**IMPORTANT CAVEAT:** The exact `FlattenedSign` + `FlattenedVerify` call shape for detached vs. attached payloads must be verified during 04-01 SDK source inspection. The `jose` GeneralSign/FlattenedSign API may need adjustment depending on whether the spec requires a detached payload JWS or an attached payload JWS.

### Pattern 6: TenantContext Extension (A2A client pool)

Add optional `a2a` field mirroring the `mcp` field established in Phase 3:

```typescript
// packages/engine/src/engine/types.ts — extend TenantContext
export interface IA2AClientManager {
  getClient(baseUrl: string): Promise<unknown>;  // returns @a2a-js/sdk Client — type-erased to avoid SDK import in engine
  closeAll(): Promise<void>;
}

export interface TenantContext {
  // ... existing fields including mcp ...
  /** Optional A2A client pool for A2AAgentNode calls (provided by @f8synapse/nodes-a2a) */
  a2a?: IA2AClientManager;
}
```

### Anti-Patterns to Avoid

- **Importing `@a2a-js/sdk` in `packages/engine`:** Violates the separation pattern established in Phase 3. The engine must remain SDK-agnostic.
- **Using `InMemoryTaskStore` in production:** Does not survive restarts. Use `StorageManagerTaskStore` wrapping the engine's `StorageManager` for A2A-04.
- **Not calling `eventBus.finished()` in AgentExecutor:** The SSE stream stays open indefinitely. Always call `finished()` after publishing the final event (with `final: true`).
- **Serving only `agent-card.json` path:** The requirement says `agent.json`. v0.3 changed the spec path to `agent-card.json`. Serve both paths during the v0.3 stabilization window for compatibility.
- **Signing Agent Cards without JCS canonicalization:** Signatures computed on non-canonical JSON will fail verification on recipients with different key ordering. Always use `canonicalize` (RFC 8785) before signing.
- **Creating a new `ClientFactory` per A2A node call:** `ClientFactory.createFromUrl()` fetches the remote Agent Card on every call. If `A2AAgentNode` is called in a loop, cache clients. Add an `A2AClientManager` pool (similar to `McpClientManager`).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JSON-RPC 2.0 over HTTP with SSE streaming | Custom JSON-RPC router + SSE emitter | `jsonRpcHandler` from `@a2a-js/sdk/server/express` | Handles method routing, parameter validation, SSE framing, concurrent request IDs, error codes |
| A2A task state machine (submitted → working → completed) | Custom state transition logic | `DefaultRequestHandler` + `ExecutionEventBus` | State transitions are automatic when AgentExecutor publishes `TaskStatusUpdateEvent` with correct `TaskState` values |
| Remote agent discovery and transport negotiation | Custom HTTP fetch + Agent Card parsing | `ClientFactory.createFromUrl()` | Handles Agent Card fetch from `/.well-known/agent-card.json`, transport preference selection, client instantiation |
| SSE event parsing on client side | Manual `ReadableStream` parsing | `client.sendMessageStream()` AsyncGenerator | Handles SSE data parsing, reconnect, event typing |
| JWS signature production (RFC 7515) | Manual base64url + HMAC/ECDSA | `jose` `FlattenedSign` / `GeneralSign` | Handles header encoding, algorithm negotiation, proper canonicalization binding |

**Key insight:** The A2A SDK handles all protocol-level concerns. The implementation work is: build the `AgentExecutor` with workflow routing + Zod validation, build the `StorageManagerTaskStore` adapter, build the `A2AAgentNode`, and wire signing.

---

## Common Pitfalls

### Pitfall 1: Well-Known Path Mismatch (v0.2 vs v0.3)

**What goes wrong:** The phase requirement says `/.well-known/agent.json` (v0.2 spec path). The `@a2a-js/sdk@0.3.10` constant `AGENT_CARD_PATH = ".well-known/agent-card.json"` and the v0.3 spec both use `agent-card.json`. A client built for v0.3 will GET `/.well-known/agent-card.json` and receive a 404 if only `agent.json` is served.

**Why it happens:** Breaking change in A2A v0.3.0 (released July 30, 2025). The requirement text pre-dates the v0.3 release.

**How to avoid:** Mount `agentCardHandler` on BOTH paths. The SDK's `AGENT_CARD_PATH` constant is the canonical v0.3 path. Clarify with stakeholders which path is required — most likely both should be served during the stabilization period.

**Warning signs:** Agent Card discovery returns 404 for v0.3 clients; v0.2 clients cannot discover the agent if only `agent-card.json` is served.

### Pitfall 2: Never calling `eventBus.finished()` (SSE hangs)

**What goes wrong:** The SSE stream never closes. Clients wait indefinitely for more events. HTTP connection stays open until timeout.

**Why it happens:** `AgentExecutor.execute()` publishes events but forgets to call `eventBus.finished()`. Unlike Node.js EventEmitter, the SDK's `ExecutionEventBus` does not auto-close.

**How to avoid:** Always call `eventBus.finished()` in all code paths of `execute()` — including error paths. Use try/finally:

```typescript
async execute(ctx: RequestContext, bus: ExecutionEventBus): Promise<void> {
  try {
    // ... logic ...
  } finally {
    bus.finished(); // Always fires
  }
}
```

**Warning signs:** Streaming requests hang; SSE connections accumulate in server logs; client `for await` loops never terminate.

### Pitfall 3: InMemoryTaskStore in Production (Task State Lost on Restart)

**What goes wrong:** A2A-04 requires task state to survive restarts. `InMemoryTaskStore` (the SDK default) loses all state on process restart. Long-running tasks submitted before a deploy are irretrievable.

**Why it happens:** `DefaultRequestHandler` defaults to `InMemoryTaskStore` if no custom store is provided. Easy to miss in development where restarts are fast.

**How to avoid:** Always inject `StorageManagerTaskStore` (wrapping engine's `StorageManager`) when constructing `DefaultRequestHandler`. Add a test that constructs a new `DefaultRequestHandler` with the same `StorageManagerTaskStore` and verifies a previously saved task is still loadable.

**Warning signs:** `getTask` returns `TaskNotFoundError` after server restart for tasks that were `working` or `submitted`.

### Pitfall 4: Agent Card Signing Without JCS Canonicalization

**What goes wrong:** Two implementations produce different signatures for the same logical Agent Card because JSON key ordering varies. Verification fails even for valid cards.

**Why it happens:** Standard `JSON.stringify()` does not guarantee key order. Two implementations may produce `{"name":"foo","url":"..."}` vs `{"url":"...","name":"foo"}` — different bytes, different signature.

**How to avoid:** Always pass the card through `canonicalize()` (RFC 8785 JCS) before signing. The `canonicalize` npm package implements this for JavaScript.

**Warning signs:** `verifyAgentCard()` fails on legitimate cards from the same system after a code change that altered object construction order.

### Pitfall 5: A2A Protocol Instability — v0.3 Is Stabilizing, Not Stable

**What goes wrong:** Implementation details (specific method signatures, TaskState enum values, streaming event shapes) may shift in minor releases. The project note says "treat as stabilizing, not stable."

**Why it happens:** The `@a2a-js/sdk` has had 16 versions; v0.3.10 is 2 weeks old as of research date. The protocol is under active development under Linux Foundation stewardship.

**How to avoid:**
1. Pin to `@a2a-js/sdk@0.3.10` (exact version or `^0.3.10` for patch-only updates)
2. The dedicated Plan 04-01 (research step) should inspect SDK source before implementation
3. Do not rely on undocumented behaviors — only use APIs present in the `.d.ts` files verified in this research
4. Log the SDK version at A2A server startup for debugging

**Warning signs:** TypeScript type errors after `pnpm update` for `@a2a-js/sdk`; runtime method-not-found errors on JSON-RPC methods.

### Pitfall 6: `ClientFactory.createFromUrl()` Per Node Execution (Performance)

**What goes wrong:** Each `A2AAgentNode` execution creates a new `ClientFactory`, fetches the remote Agent Card, and instantiates a new transport. This is 1-3 HTTP round trips before the actual message is sent.

**Why it happens:** Treating `A2AAgentNode` like a stateless HTTP node (which it is not — it has connection/discovery overhead).

**How to avoid:** An `A2AClientManager` pool (similar to `McpClientManager` in Phase 3) should cache `Client` instances keyed by `agentBaseUrl`. The client is reusable across calls. Cache on `TenantContext.a2a`.

**Warning signs:** A2A node calls that should be fast take 500ms+ due to Agent Card fetch overhead on every execution.

---

## Code Examples

Verified patterns from official sources:

### Agent Card Definition (v0.3)

```typescript
// Source: @a2a-js/sdk@0.3.10 dist/extensions-DvruCIzw.d.ts AgentCard type (verified)
import type { AgentCard } from '@a2a-js/sdk';
import { AGENT_CARD_PATH } from '@a2a-js/sdk'; // = ".well-known/agent-card.json"

const agentCard: AgentCard = {
  name: 'f8synapse Engine',
  description: 'AI-native workflow engine with A2A interoperability',
  protocolVersion: '0.3.0',
  version: '0.1.0',
  url: 'http://localhost:4000/a2a/jsonrpc',
  preferredTransport: 'JSONRPC',
  additionalInterfaces: [
    { url: 'http://localhost:4000/a2a/rest', transport: 'HTTP+JSON' },
  ],
  capabilities: {
    streaming: true,
    pushNotifications: false,
  },
  defaultInputModes: ['text'],
  defaultOutputModes: ['text'],
  skills: [
    {
      id: 'run-workflow',
      name: 'Run Workflow',
      description: 'Execute a named workflow with inputs and return results',
    },
  ],
};
```

### Task Lifecycle States

```typescript
// Source: @a2a-js/sdk@0.3.10 - verified from spec fetch at a2a-protocol.org/v0.3.0/specification/
// TaskState enum values (used in TaskStatusUpdateEvent.status.state):
// 'submitted' | 'working' | 'completed' | 'failed' | 'cancelled' | 'auth-required'
```

### Client: Discover and Send a Message

```typescript
// Source: @a2a-js/sdk@0.3.10 dist/client/index.d.ts (verified)
import { ClientFactory } from '@a2a-js/sdk/client';
import { v4 as uuidv4 } from 'uuid';

const factory = new ClientFactory(); // Uses default JSON-RPC and REST transports
const client = await factory.createFromUrl('https://remote-agent.example.com');
// ^ Fetches /.well-known/agent-card.json, selects preferred transport, returns Client

const result = await client.sendMessage({
  message: {
    messageId: uuidv4(),
    role: 'user',
    parts: [{ kind: 'text', text: '{"workflowId": "my-workflow", "inputs": {"query": "hello"}}' }],
    kind: 'message',
  },
});
// result is Message | Task

// For streaming:
const stream = client.sendMessageStream({ message: { /* ... */ } });
for await (const event of stream) {
  // event is Message | Task | TaskStatusUpdateEvent | TaskArtifactUpdateEvent
  console.log(event);
}
```

### Zod Validation Inside AgentExecutor (A2A-06)

```typescript
// Pattern for prompt injection protection
import { z } from 'zod';

const taskInputSchema = z.object({
  workflowId: z.string().min(1).max(256).regex(/^[a-zA-Z0-9_-]+$/),
  inputs: z.record(z.string(), z.string().max(10000)).optional(),
});

// In AgentExecutor.execute():
const textPart = requestContext.userMessage.parts.find(p => p.kind === 'text');
const parseResult = taskInputSchema.safeParse(
  JSON.parse(textPart?.kind === 'text' ? textPart.text : '{}')
);
if (!parseResult.success) {
  // Publish failed status and return — task never reaches workflow execution
  return;
}
const { workflowId, inputs } = parseResult.data;
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `/.well-known/agent.json` | `/.well-known/agent-card.json` | A2A v0.3.0 (July 2025) | Breaking change — serve both paths during stabilization |
| No signing support | `AgentCard.signatures?: AgentCardSignature[]` (JWS) | A2A v0.3.0, PR #917 | New — SDK has types but no signing helpers; use `jose` |
| JSON-RPC + SSE only | JSON-RPC + REST + gRPC (all three transports) | A2A v0.3.0 | gRPC added for Node.js with optional peer deps; use JSON-RPC for simplicity |
| Python-only official SDK | Official JS/TS SDK at a2aproject/a2a-js | 2025 | `@a2a-js/sdk` is now the canonical TypeScript implementation |
| Single SDK package | Multi-entrypoint: `@a2a-js/sdk`, `@a2a-js/sdk/server`, `@a2a-js/sdk/server/express`, `@a2a-js/sdk/client` | v0.3.x | Import from the specific entrypoint to avoid bundling unused code |

**Deprecated/outdated:**
- `A2AExpressApp` class: marked `@deprecated` in SDK v0.3.10. Use `agentCardHandler`, `jsonRpcHandler`, `restHandler` directly.
- `/.well-known/agent.json` path: superseded by `agent-card.json` in v0.3; still used in phase requirement A2A-01.

---

## Open Questions

1. **A2A-01: `agent.json` vs `agent-card.json` — which path does the requirement actually intend?**
   - What we know: v0.3 spec and `@a2a-js/sdk@0.3.10` both use `agent-card.json`. The requirement says `agent.json` (likely written before v0.3 release). The SDK constant `AGENT_CARD_PATH = ".well-known/agent-card.json"` is explicit.
   - What's unclear: Whether external A2A clients the team expects to integrate with use v0.2 or v0.3.
   - Recommendation: Serve BOTH paths in the implementation. Document the discrepancy in the plan. The planner should add a note to clarify with stakeholders.

2. **A2A-05: Exact JWS detached vs. attached payload for Agent Card signing**
   - What we know: `AgentCardSignature` has `protected` and `signature` — this is JWS JSON Serialization format without a payload field, suggesting detached payload JWS. The `jose` library's `FlattenedSign` supports detached payloads via the `setUnprotectedHeader`/`setProtectedHeader` flow.
   - What's unclear: Whether the A2A spec v0.3 mandates attached or detached payload, and whether recipients expect the canonical JSON as the payload or a hash of it.
   - Recommendation: Plan 04-01 MUST inspect the a2a-js SDK source and v0.3 spec signing section before implementing. Do not guess the JWS payload binding.

3. **A2A-04: How to store A2A Tasks in `IExecutionStore` without schema conflicts**
   - What we know: `IExecutionStore` stores `WorkflowExecution` objects. A2A `Task` is a different shape. The `StorageManagerTaskStore` adapter must serialize/deserialize `Task` JSON using an `a2a_task__` key prefix.
   - What's unclear: Whether the key prefix approach might collide with future StorageManager operations, or whether a dedicated storage key namespace is needed.
   - Recommendation: Use the `a2a_task__` prefix approach in a separate `a2a-tasks` namespace. If `IExecutionStore` supports a `namespace` or `prefix` parameter, use it; otherwise use the key prefix as shown in Pattern 3 above.

4. **A2A-03: Should `A2AAgentNode` support streaming responses from remote agents?**
   - What we know: `ClientFactory` and the `Client` both support `sendMessageStream()` returning an `AsyncGenerator`. A workflow node that streams would need to buffer or relay events.
   - What's unclear: Whether `NodeResult` can carry streaming data, or if the node should buffer the full response before returning.
   - Recommendation: Start with `sendMessage()` (non-streaming), returning the complete `Task`/`Message` as `NodeResult.data`. Streaming delegation can be added in a future phase when the NodeResult interface supports it.

5. **jose payload canonicalization: does `canonicalize` (RFC 8785) need to be added as a dependency?**
   - What we know: `jose` itself does not implement JCS. A separate `canonicalize` npm package exists. `node:crypto` cannot do JCS natively.
   - What's unclear: Whether the official a2a-js samples use JCS, or whether a simpler `JSON.stringify()` with sorted keys suffices for the project's use case.
   - Recommendation: Plan 04-01 must check the sigstore-a2a Python reference implementation for the signing flow. If JCS is required, add `canonicalize` as a dependency. If `jose` handles payload encoding adequately for this project's verification requirements, omit `canonicalize`.

---

## Sources

### Primary (HIGH confidence)

- `@a2a-js/sdk@0.3.10` — Direct npm package inspection: unpacked `.d.ts` files for `dist/index.d.ts`, `dist/server/index.d.ts`, `dist/client/index.d.ts`, `dist/server/express/index.d.ts`, `dist/a2a_request_handler-BuP9LgXH.d.ts`, `dist/extensions-DvruCIzw.d.ts`. All API types verified from source.
- `a2a-protocol.org/v0.3.0/specification/` — Official v0.3.0 spec: Task lifecycle states, Agent Card format, JWS signing structure, SSE streaming protocol, JSON-RPC method names.
- `a2a-protocol.org/latest/specification/` — Latest spec (matches v0.3.0): task lifecycle, Agent Card, SSE semantics.
- Codebase direct analysis — `TenantContext`, `IMcpClientManager` pattern, `INodeImplementation`, `McpToolNode`, `StorageManager`, `IExecutionStore`, `nodes-mcp/package.json`, `nodes-ai/index.ts`.
- `npm info @a2a-js/sdk` — Version 0.3.10, published 2026-02-08, 1 dependency (uuid), Apache 2.0.
- `npm info jose` — Version 6.1.3, zero deps, MIT license.

### Secondary (MEDIUM confidence)

- GitHub: `a2aproject/A2A/releases/tag/v0.3.0` — v0.3.0 breaking changes: well-known path changed to `agent-card.json`, `signatures` field added, mTLS + oauth2 security schemes added.
- GitHub: `a2aproject/A2A/issues/916` — AgentCard signing feature request, confirmed closed/merged via PR #917, JWS format selected.
- WebSearch (multiple sources agreeing): `AGENT_CARD_PATH` changed from `agent.json` to `agent-card.json` in v0.3.0.
- semgrep.dev A2A security guide — Prompt injection risks, input validation patterns, agent card spoofing concerns.

### Tertiary (LOW confidence)

- jose `FlattenedSign` + A2A `AgentCardSignature` signing integration: pattern derived from jose API docs + AgentCardSignature type structure. **Exact signing flow MUST be verified in Plan 04-01 before implementation.**
- `StorageManagerTaskStore` adapter: architecture is sound but the exact key storage format within `IExecutionStore` must be verified against the store's actual `save()` signature during implementation.
- `canonicalize` npm package for RFC 8785 JCS: identified as needed but not confirmed as the approach in any verified A2A TypeScript example.

---

## Metadata

**Confidence breakdown:**
- Standard stack (SDK, Express, jose, zod): HIGH — All versions confirmed from npm registry; SDK API verified from unpacked .d.ts files
- Architecture (A2AServer, A2AAgentNode, StorageManagerTaskStore): HIGH — Patterns derived directly from verified SDK types; follow established nodes-mcp pattern
- Agent Card signing (AgentCardSigner, jose integration): MEDIUM — jose API verified, AgentCardSignature type verified; exact JWS payload binding pending 04-01 inspection
- Pitfalls: HIGH — well-known path change verified; SSE hang verified from SDK types; storage pitfall verified from architecture analysis
- Open questions: 5 questions identified; all resolvable in Plan 04-01 or early in implementation

**Research date:** 2026-02-22
**Valid until:** 2026-03-08 (fast-moving protocol; check @a2a-js/sdk changelog before implementation — 16 versions in ~9 months)

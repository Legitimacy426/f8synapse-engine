---
phase: 04-a2a-agent-interoperability
verified: 2026-02-22T07:10:00Z
status: passed
score: 13/13 must-haves verified
re_verification: false
---

# Phase 4: A2A Agent Interoperability Verification Report

**Phase Goal:** The engine can receive inbound A2A tasks from external agents and delegate workflow steps to remote A2A-compatible agents — it is a first-class participant in multi-agent ecosystems
**Verified:** 2026-02-22T07:10:00Z
**Status:** passed
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

All truths are drawn directly from `must_haves.truths` across the three plan frontmatters (04-01, 04-02, 04-03).

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A2A task state survives a simulated server restart (save then load from a fresh TaskStore instance backed by the same IExecutionStore) | VERIFIED | StorageManagerTaskStore.test.ts line: "task state survives a simulated restart (new TaskStore instance, same IExecutionStore)" — passes |
| 2 | A malformed JSON input to WorkflowAgentExecutor publishes a failed TaskStatusUpdateEvent and calls eventBus.finished() | VERIFIED | WorkflowAgentExecutor.test.ts: "publishes failed status when text part is not valid JSON" — passes; try/finally in execute() guarantees finished() |
| 3 | A valid structured input to WorkflowAgentExecutor reaches workflow execution and publishes a completed TaskStatusUpdateEvent | VERIFIED | WorkflowAgentExecutor.test.ts: "calls engine.executeWorkflow on valid input and publishes completed status" — passes |
| 4 | Engine package has zero imports from @a2a-js/sdk — IA2AClientManager uses type-erased Promise<unknown> | VERIFIED | grep of packages/engine/src/ returns only a comment string, no import statements; IA2AClientManager.getClient() signature is Promise<unknown> |
| 5 | Agent Card is served at both /.well-known/agent-card.json (v0.3) and /.well-known/agent.json (v0.2 compat) | VERIFIED | A2AServer.ts lines 52-53: app.get('/.well-known/agent-card.json', ...) and app.get('/.well-known/agent.json', ...); A2AServer.test.ts confirms both paths — 2 tests pass |
| 6 | A2A JSON-RPC endpoint is mounted and routes to DefaultRequestHandler | VERIFIED | A2AServer.ts line 56: app.use('/a2a/jsonrpc', jsonRpcHandler({ requestHandler, ... })); test "mounts jsonRpcHandler at /a2a/jsonrpc" passes |
| 7 | A2AAgentNode sends a message to a remote A2A agent and returns the response as NodeResult | VERIFIED | A2AAgentNode.ts: calls tenantContext.a2a.getClient(cfg.agentBaseUrl) then (client as any).sendMessage({...}), returns { success: true, data: response }; 2 matching tests pass |
| 8 | A2AClientManager caches clients by baseUrl — second call for same URL does not re-fetch Agent Card | VERIFIED | A2AClientManager.ts: Map<string, unknown> cache, getClient() returns cached entry if present; A2AAgentNode.test.ts "caches clients by baseUrl — second call does not re-fetch Agent Card" passes |
| 9 | registerA2ANodes() registers a2a_agent type in NodeRegistry | VERIFIED | index.ts: registerA2ANodes() calls registry.registerByType('a2a_agent', factory()); test "registers a2a_agent type in NodeRegistry" passes |
| 10 | signAgentCard produces an Agent Card with a non-empty signatures array containing valid JWS | VERIFIED | AgentCardSigner.ts: FlattenedSign with ES256, appends to signatures[]; 2 tests confirm non-empty array and protected+signature fields |
| 11 | verifyAgentCard returns true for a card signed with the corresponding private key | VERIFIED | AgentCardSigner.ts: flattenedVerify loop over signatures[]; test "returns true for validly signed card" passes with real ES256 key pair |
| 12 | verifyAgentCard returns false for a card whose content was tampered after signing | VERIFIED | AgentCardSigner.ts: canonical form of tampered card differs from signed form; test "returns false for tampered card" passes |
| 13 | Signing uses JCS canonicalization (RFC 8785) so key ordering differences do not break verification | VERIFIED | AgentCardSigner.ts: canonicalize() from 'canonicalize' package; test "canonicalization ensures key order independence" passes |

**Score:** 13/13 truths verified

---

## Required Artifacts

| Artifact | Plan | Status | Details |
|----------|------|--------|---------|
| `packages/nodes-a2a/package.json` | 04-01 | VERIFIED | Present; contains @a2a-js/sdk@^0.3.10, express@^4.21.2, jose@^6.1.3, zod@^4.3.5, canonicalize@^2.1.0 |
| `packages/nodes-a2a/src/StorageManagerTaskStore.ts` | 04-01 | VERIFIED | 49 lines; implements TaskStore; save() and load() both delegate to IExecutionStore with a2a_task__ prefix |
| `packages/nodes-a2a/src/WorkflowAgentExecutor.ts` | 04-01 | VERIFIED | 154 lines; implements AgentExecutor; Zod validation boundary, try/finally for finished(), publishCompleted/publishFailed helpers |
| `packages/engine/src/engine/types.ts` | 04-01 | VERIFIED | Contains IA2AClientManager interface (lines 216-225) and TenantContext.a2a? field (line 288) |
| `packages/nodes-a2a/src/A2AServer.ts` | 04-02 | VERIFIED | 62 lines; startA2AServer() mounts agentCardHandler at both well-known paths, jsonRpcHandler at /a2a/jsonrpc, restHandler at /a2a/rest |
| `packages/nodes-a2a/src/A2AAgentNode.ts` | 04-02 | VERIFIED | 63 lines; A2AAgentNode implements INodeImplementation; uses tenantContext.a2a.getClient(); graceful error on missing a2a |
| `packages/nodes-a2a/src/A2AClientManager.ts` | 04-02 | VERIFIED | 54 lines; implements IA2AClientManager; Map<string, unknown> cache; createFromUrl on cache miss |
| `packages/nodes-a2a/src/AgentCardSigner.ts` | 04-03 | VERIFIED | 94 lines; signAgentCard uses FlattenedSign+canonicalize; verifyAgentCard uses flattenedVerify+canonicalize; signature stripping before hash |
| `packages/nodes-a2a/src/index.ts` | 04-01/02/03 | VERIFIED | Exports StorageManagerTaskStore, WorkflowAgentExecutor, signAgentCard, verifyAgentCard, startA2AServer, A2AAgentNode, A2AClientManager, registerA2ANodes |

---

## Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| StorageManagerTaskStore.ts | IExecutionStore | save() calls store.save(); load() calls store.load() | WIRED | Lines 34 and 42 in StorageManagerTaskStore.ts confirm both calls |
| WorkflowAgentExecutor.ts | zod | taskInputSchema.parse via safeParse() on every inbound message | WIRED | taskInputSchema defined with z.object(); safeParse called in parseAndValidate() |
| A2AServer.ts | @a2a-js/sdk/server/express | agentCardHandler, jsonRpcHandler, restHandler imported and mounted | WIRED | All three handlers imported line 3; mounted at lines 52-59 |
| A2AAgentNode.ts | A2AClientManager | tenantContext.a2a.getClient(baseUrl) for cached client access | WIRED | Line 44: const client = await tenantContext.a2a.getClient(cfg.agentBaseUrl) |
| index.ts | NodeRegistry | registerA2ANodes() calls registry.registerByType('a2a_agent', factory()) | WIRED | Lines 29-32 in index.ts; test confirms a2a_agent type registration |
| AgentCardSigner.ts | jose | FlattenedSign for signing, flattenedVerify for verification | WIRED | Line 1 import; FlattenedSign used lines 37-39; flattenedVerify used lines 80-86 |
| AgentCardSigner.ts | canonicalize | RFC 8785 JCS canonicalization before signing and before verification | WIRED | Line 2 import; canonicalize() called in both signAgentCard (line 31) and verifyAgentCard (line 70) |

---

## Requirements Coverage

| Requirement | Plan | Description | Status | Evidence |
|-------------|------|-------------|--------|----------|
| A2A-01 | 04-02 | Engine publishes A2A Agent Card at /.well-known/agent.json per tenant | SATISFIED | A2AServer.ts mounts agentCardHandler at /.well-known/agent.json (line 53); also at /.well-known/agent-card.json for v0.3 compat (line 52) |
| A2A-02 | 04-02 | A2A TaskManager handles inbound task lifecycle (send, get, cancel, streaming) | SATISFIED | A2AServer.ts wires DefaultRequestHandler from @a2a-js/sdk with StorageManagerTaskStore and WorkflowAgentExecutor; JSON-RPC at /a2a/jsonrpc and REST at /a2a/rest; DefaultRequestHandler implements the full task lifecycle |
| A2A-03 | 04-02 | A2AAgentNode delegates workflow steps to remote A2A-compatible agents | SATISFIED | A2AAgentNode.ts sends typed A2A message via tenantContext.a2a.getClient().sendMessage(); registered as 'a2a_agent' type via registerA2ANodes() |
| A2A-04 | 04-01 | A2A task state stored durably via StorageManager (survives server restarts) | SATISFIED | StorageManagerTaskStore serializes Tasks into PersistentWorkflowExecution with a2a_task__ prefix; test "task state survives a simulated restart" explicitly verifies this with new store instance on same IExecutionStore |
| A2A-05 | 04-03 | A2A Agent Cards signed to prevent spoofing | SATISFIED | AgentCardSigner.ts implements signAgentCard (ES256+JCS) and verifyAgentCard; tamper detection verified by test; key-order independence via RFC 8785 canonicalization |
| A2A-06 | 04-01 | All A2A task inputs validated with Zod schemas to prevent prompt injection | SATISFIED | WorkflowAgentExecutor.ts taskInputSchema validates workflowId with regex /^[a-zA-Z0-9_-]+$/; test "publishes failed status when workflowId contains path traversal characters (A2A-06)" passes |

All 6 A2A requirements are accounted for across the three plans. No orphaned requirements found.

---

## Anti-Patterns Found

None detected. Scan results:
- No TODO/FIXME/XXX/HACK/PLACEHOLDER comments in any implementation file
- No empty return null / return {} / return [] implementations
- No console.log-only handlers
- No stub patterns (all 6 source files are substantive implementations)

---

## Human Verification Required

### 1. Runtime A2A Protocol Compliance

**Test:** Start startA2AServer(), then use a real A2A client (curl or @a2a-js/sdk Client) to POST to /a2a/jsonrpc and fetch /.well-known/agent-card.json.
**Expected:** Agent Card JSON returned at both well-known paths; task/send via JSON-RPC completes without error.
**Why human:** Test suite mocks Express and @a2a-js/sdk internals. Integration behavior (HTTP binding, JSON-RPC framing, SSE streaming lifecycle) requires a live server.

### 2. A2AClientManager with Real Remote Agent

**Test:** Point A2AAgentNode at a live A2A-compatible agent (e.g., a second local instance of this engine), run a workflow step with type 'a2a_agent'.
**Expected:** Agent Card fetched on first call, cached on second call (observable via network traffic); sendMessage response returned as NodeResult.data.
**Why human:** ClientFactory.createFromUrl() makes real HTTP calls; mock in tests uses vi.fn(). Real transport negotiation and Agent Card parsing cannot be unit-tested.

### 3. signAgentCard / verifyAgentCard Cross-Implementation Interop

**Test:** Sign a card with this implementation, attempt verification using a different A2A-spec-compliant library (e.g., reference Python implementation).
**Expected:** Verification succeeds — JCS canonicalization and JWS structure are spec-compliant.
**Why human:** Interoperability with external A2A implementations cannot be verified programmatically within this repository.

---

## Test Suite Results

| Test File | Tests | Status |
|-----------|-------|--------|
| StorageManagerTaskStore.test.ts | 4 | All pass |
| WorkflowAgentExecutor.test.ts | 7 | All pass |
| A2AServer.test.ts | 9 | All pass |
| A2AAgentNode.test.ts (A2AAgentNode + A2AClientManager + registerA2ANodes) | 11 | All pass |
| AgentCardSigner.test.ts | 8 | All pass |
| **Total** | **39** | **39/39 pass** |

---

## Summary

Phase 04 goal is fully achieved. The engine is a first-class participant in multi-agent A2A ecosystems:

**Inbound path:** External agents can discover the engine via Agent Card at both /.well-known/agent-card.json (v0.3) and /.well-known/agent.json (v0.2 compat). Inbound tasks arrive via JSON-RPC at /a2a/jsonrpc or REST at /a2a/rest. WorkflowAgentExecutor validates all inputs with a Zod schema (including injection guard regex on workflowId) before routing to the workflow engine. Task state is persisted durably via StorageManagerTaskStore wrapping IExecutionStore with a2a_task__ prefixed keys.

**Outbound path:** Workflow steps can delegate to remote A2A agents via A2AAgentNode (type: 'a2a_agent'). A2AClientManager caches one client per agent base URL to avoid redundant Agent Card fetches. The engine package remains completely @a2a-js/sdk-free — IA2AClientManager uses Promise<unknown> on TenantContext.a2a.

**Security:** Agent Cards can be signed with ES256 JWS and verified against public keys. JCS canonicalization (RFC 8785) prevents key-ordering attacks. Tamper detection is verified with real crypto in tests (no mocking).

All 6 requirements (A2A-01 through A2A-06) are satisfied. 39 unit tests pass. No stubs, placeholders, or anti-patterns found. Three human verification items identified for runtime integration behavior.

---

_Verified: 2026-02-22T07:10:00Z_
_Verifier: Claude (gsd-verifier)_

---
phase: 04-a2a-agent-interoperability
plan: 02
subsystem: a2a
tags: [a2a-js-sdk, express, vitest, tdd, clientfactory, defaultrequesthandler, agentcard]

requires:
  - phase: 04-a2a-agent-interoperability
    provides: "StorageManagerTaskStore, WorkflowAgentExecutor — the two adapters required by DefaultRequestHandler"

provides:
  - "A2AServer: Express server mounting Agent Card at both /.well-known/agent-card.json (v0.3) and /.well-known/agent.json (v0.2 compat)"
  - "A2AAgentNode: INodeImplementation for outbound A2A delegation via tenantContext.a2a.getClient()"
  - "A2AClientManager: IA2AClientManager implementation with Map-based client caching by baseUrl"
  - "registerA2ANodes(): registers a2a_agent type in NodeRegistry"
  - "39 total tests passing across all nodes-a2a test files"

affects:
  - 04-03-agent-card-signing
  - engine-TenantContext

tech-stack:
  added:
    - "No new dependencies — used existing @a2a-js/sdk, express, and @f8synapse/engine workspace dep"
  patterns:
    - "Type-erased cast pattern: (client as any).sendMessage() mirrors McpToolNode (client as any).callTool() — getClient() returns Promise<unknown> to stay SDK-free in engine"
    - "Dual well-known paths: Agent Card served at both /.well-known/agent-card.json (v0.3) and /.well-known/agent.json (v0.2) for backward compatibility"
    - "ClientFactory singleton per manager: one ClientFactory instance shared across all getClient() calls — createFromUrl fetches Agent Card only on first call per URL"
    - "vi.hoisted() + regular function constructors: avoids ReferenceError hoisting issue when mocking constructors in vitest"

key-files:
  created:
    - "packages/nodes-a2a/src/A2AServer.ts"
    - "packages/nodes-a2a/src/A2AAgentNode.ts"
    - "packages/nodes-a2a/src/A2AClientManager.ts"
    - "packages/nodes-a2a/src/__tests__/A2AServer.test.ts"
    - "packages/nodes-a2a/src/__tests__/A2AAgentNode.test.ts"
  modified:
    - "packages/nodes-a2a/src/index.ts (added startA2AServer, A2AServerOptions, A2AAgentNode, A2AAgentNodeConfig, A2AClientManager, registerA2ANodes exports)"

key-decisions:
  - "A2AClientManager uses a single ClientFactory instance with createFromUrl() — matches @a2a-js/sdk client API; factory handles transport negotiation from Agent Card"
  - "vi.hoisted() used for constructor mocks to avoid ReferenceError in vitest hoisting — regular function keyword required (arrow functions not constructable with new)"
  - "A2AAgentNode uses (client as any).sendMessage() — getClient() returns Promise<unknown> from IA2AClientManager; cast is intentional and contained in nodes-a2a leaf package (mirrors McpToolNode pattern)"
  - "UserBuilder.noAuthentication used for both jsonRpcHandler and restHandler — auth is a concern for the application layer, not the base server setup"

patterns-established:
  - "A2AServer: dual agentCardHandler routes for A2A v0.2/v0.3 protocol compat"
  - "A2AClientManager: Map<string, unknown> cache with single ClientFactory — same shape as McpClientManager"
  - "registerA2ANodes: Map factory pattern identical to registerMcpNodes — consistent plugin registration API"

requirements-completed:
  - A2A-01
  - A2A-02
  - A2A-03

duration: 6min
completed: 2026-02-22
---

# Phase 4 Plan 2: A2AServer + A2AAgentNode + A2AClientManager Summary

**Express A2A server with dual Agent Card paths (v0.2/v0.3 compat), JSON-RPC + REST transports, cached outbound A2A client pool via ClientFactory, and a2a_agent node registered — 39 tests passing**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-02-22T04:02:13Z
- **Completed:** 2026-02-22T04:08:00Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- Implemented `startA2AServer`: mounts `DefaultRequestHandler` (from @a2a-js/sdk) with `agentCardHandler` at both `/.well-known/agent-card.json` (A2A v0.3) and `/.well-known/agent.json` (v0.2 backward compat). JSON-RPC at `/a2a/jsonrpc`, REST at `/a2a/rest`. Uses `StorageManagerTaskStore` by default for durable task state (A2A-01, A2A-02).
- Implemented `A2AClientManager`: wraps `@a2a-js/sdk/client` `ClientFactory` with a `Map<string, unknown>` cache keyed by baseUrl. First call fetches Agent Card via `createFromUrl`; subsequent calls return cached client. `closeAll()` clears the cache. Satisfies `IA2AClientManager` interface from engine.
- Implemented `A2AAgentNode`: `INodeImplementation` for outbound delegation. Reads `agentBaseUrl` and `messageText` from config, calls `tenantContext.a2a.getClient()`, sends a typed A2A message, returns `NodeResult`. Gracefully handles missing `tenantContext.a2a`. Uses `(client as any).sendMessage()` — same type-erased pattern as McpToolNode (A2A-03).
- Added `registerA2ANodes()` to `index.ts`: registers `a2a_agent` factory in `NodeRegistry`, matching the `registerMcpNodes()` API from Phase 03.

## Task Commits

Each task was committed atomically:

1. **Task 1: A2AServer with Agent Card + JSON-RPC endpoints (TDD)** - `76bf2a0` (feat)
2. **Task 2: A2AAgentNode, A2AClientManager, registerA2ANodes (TDD)** - `379c12f` (feat)

**Plan metadata:** (docs commit - see below)

_Note: TDD tasks — test written first (RED), implementation added (GREEN), all passing_

## Files Created/Modified

- `packages/nodes-a2a/src/A2AServer.ts` - `startA2AServer()` function + `A2AServerOptions` interface
- `packages/nodes-a2a/src/A2AAgentNode.ts` - `A2AAgentNode` class + `A2AAgentNodeConfig` interface
- `packages/nodes-a2a/src/A2AClientManager.ts` - `A2AClientManager` class implementing `IA2AClientManager`
- `packages/nodes-a2a/src/__tests__/A2AServer.test.ts` - 9 unit tests for A2AServer (vi.hoisted mocks)
- `packages/nodes-a2a/src/__tests__/A2AAgentNode.test.ts` - 11 unit tests (A2AAgentNode + A2AClientManager + registerA2ANodes)
- `packages/nodes-a2a/src/index.ts` - Added all new exports + registerA2ANodes implementation

## Decisions Made

- **A2AClientManager holds one ClientFactory**: The `ClientFactory` constructor takes optional options; using one instance for all URLs is idiomatic. `createFromUrl()` per URL fetches the Agent Card from `/.well-known/agent-card.json` and returns a typed `Client`.
- **`vi.hoisted()` for constructor mocks**: Vitest's `vi.mock()` is hoisted to top of file — referencing outer-scope variables in mock factories causes `ReferenceError`. `vi.hoisted()` creates variables before hoisting, solving the issue cleanly.
- **Regular function keyword in mock implementations**: `vi.fn().mockImplementation(function() {...})` — arrow functions cannot be called with `new`, causing `TypeError: not a constructor`. Established in Phase 03, applied consistently.
- **UserBuilder.noAuthentication for both transports**: The A2A spec allows per-deployment auth. Keeping it unauthenticated in the base server simplifies setup; applications add auth middleware as needed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed test hoisting issue — ReferenceError in express mock factory**
- **Found during:** Task 1 (TDD GREEN — first test run)
- **Issue:** `vi.mock('express', () => ({ default: mockExpress }))` factory referenced `mockExpress` which was declared after the hoisted mock block, causing `ReferenceError: Cannot access 'mockExpress' before initialization`
- **Fix:** Rewrote test using `vi.hoisted()` to declare all mock variables before mock registrations; used regular function keyword for constructable mocks
- **Files modified:** `packages/nodes-a2a/src/__tests__/A2AServer.test.ts`
- **Verification:** All 9 A2AServer tests pass after fix
- **Committed in:** `76bf2a0` (Task 1 commit — test rewrite included)

---

**Total deviations:** 1 auto-fixed (Rule 1 - bug in test mock setup)
**Impact on plan:** Essential fix for tests to work. No scope creep. The `vi.hoisted()` approach is now the established pattern for constructor mocks in this project (also established in Phase 03).

## Issues Encountered

- **Pre-existing `AgentCardSigner.test.ts`**: The `43ece7f` commit had added a TDD RED test for `AgentCardSigner` (plan 04-03 scope) but the implementation `AgentCardSigner.ts` already existed at `src/AgentCardSigner.ts`. The 8 AgentCardSigner tests were already passing. No action needed — these are correctly included in the 39-test total.

## User Setup Required

None - no external service configuration required. All dependencies were installed in plan 04-01.

## Next Phase Readiness

- `A2AServer` is ready for plan 04-03 (Agent Card signing with jose + JCS canonicalization) — the `AgentCardSigner.ts` implementation and tests already exist from plan 04-03's RED commit
- `A2AClientManager` can be set on `tenantContext.a2a` by applications; `A2AAgentNode` will pick it up automatically
- `registerA2ANodes(registry)` mirrors `registerMcpNodes(registry)` — consistent plugin registration API for applications

---
*Phase: 04-a2a-agent-interoperability*
*Completed: 2026-02-22*

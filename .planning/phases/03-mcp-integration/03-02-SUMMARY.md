---
phase: 03-mcp-integration
plan: 02
subsystem: mcp
tags: [mcp, model-context-protocol, nodes-mcp, tool-node, prefix-stripping, vitest, unit-tests]

# Dependency graph
requires:
  - phase: 03-mcp-integration
    plan: 01
    provides: "@f8synapse/nodes-mcp scaffold, McpClientManager, IMcpClientManager interface in engine, TenantContext.mcp field"
provides:
  - "McpToolNode implementing INodeImplementation — registered as mcp_tool type"
  - "serverName__toolName prefix stripping before callTool() (MCP-03)"
  - "McpToolConfig interface exported from @f8synapse/nodes-mcp"
  - "registerMcpNodes() fully wired — mcp_tool factory registered"
  - "Unit tests: 9 for McpToolNode, 6 for McpClientManager (15 total, no real subprocess)"
affects: [03-03-PLAN.md]

# Tech tracking
tech-stack:
  added: ["vitest@^4.0.18 (nodes-mcp devDep)", "vitest.config.ts for nodes-mcp package"]
  patterns:
    - "Tool name prefixing: serverName__toolName stored, prefix stripped before callTool()"
    - "Descriptive guard error when tenantContext.mcp is absent — tells developer exactly how to fix"
    - "SDK constructor mocking in vitest: use vi.fn().mockImplementation(function(){}) not arrow fn"
    - "Track constructor call count via closure variable when vi.mocked() can't spy on plain function"

key-files:
  created:
    - packages/nodes-mcp/src/McpToolNode.ts
    - packages/nodes-mcp/src/__tests__/McpToolNode.test.ts
    - packages/nodes-mcp/src/__tests__/McpClientManager.test.ts
    - packages/nodes-mcp/vitest.config.ts
  modified:
    - packages/nodes-mcp/src/index.ts
    - packages/nodes-mcp/package.json

key-decisions:
  - "McpToolNode uses (client as any).callTool() — getClient() returns Promise<unknown> from IMcpClientManager; the cast is intentional and documented"
  - "Prefix stripping handles both 'serverName__rawToolName' and 'rawToolName' (no prefix) — toolName without __ passes through unchanged"
  - "MCP SDK constructor mocks use regular function() not arrow functions — arrow functions cannot be used as constructors with new keyword in vitest"
  - "Constructor call count tracked via closure counter (not vi.mocked()) — required because vi.mock factory returns plain functions not vi.fn() spies"

patterns-established:
  - "Pattern: INodeImplementation.execute() guards tenantContext?.mcp early and returns descriptive error — avoids cryptic undefined access errors"
  - "Pattern: SDK constructors mocked with regular function keyword in vi.fn().mockImplementation() — arrow functions are not constructable"

requirements-completed: [MCP-01, MCP-03]

# Metrics
duration: 3min
completed: 2026-02-22
---

# Phase 03 Plan 02: McpToolNode Implementation and Unit Tests Summary

**McpToolNode registered as mcp_tool via IMcpClientManager with serverName__ prefix stripping, plus 15 passing unit tests mocking the MCP SDK with no subprocess spawned**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-02-22T03:20:44Z
- **Completed:** 2026-02-22T03:23:45Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- Implemented `McpToolNode` class: `execute()` calls MCP tool via `tenantContext.mcp.getClient()`, strips `serverName__` prefix, returns `{ success, data/error }` matching NodeResult interface
- Wired `registerMcpNodes()` with actual `mcp_tool` factory — previously a placeholder from plan 03-01
- Exported `McpToolNode` and `McpToolConfig` from `@f8synapse/nodes-mcp` public API
- Added vitest to `@f8synapse/nodes-mcp` devDependencies with `"test": "vitest run"` script
- All 15 unit tests pass: 9 for McpToolNode (success, prefix strip, no-prefix, missing mcp, getClient throws, validate errors, validate pass, undefined tenantContext) and 6 for McpClientManager (lazy connect, caching, prefixed names, empty before connect, closeAll clears pool, instance independence)

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement McpToolNode and register as mcp_tool** - `0cb627f` (feat)
2. **Task 2: Unit tests for McpToolNode and McpClientManager** - `99bb2e7` (test)

**Plan metadata:** (this commit)

## Files Created/Modified

- `packages/nodes-mcp/src/McpToolNode.ts` - McpToolNode class with execute(), validate(), McpToolConfig interface
- `packages/nodes-mcp/src/index.ts` - registerMcpNodes() wired with mcp_tool factory; McpToolNode/McpToolConfig exported
- `packages/nodes-mcp/src/__tests__/McpToolNode.test.ts` - 9 unit tests; mock IMcpClientManager with fake callTool()
- `packages/nodes-mcp/src/__tests__/McpClientManager.test.ts` - 6 unit tests; vi.mock() for Client and StdioClientTransport
- `packages/nodes-mcp/vitest.config.ts` - Node environment, include src/**/*.test.ts
- `packages/nodes-mcp/package.json` - Added vitest devDep, added "test" script

## Decisions Made

- **`(client as any).callTool()` cast is intentional** — `IMcpClientManager.getClient()` returns `Promise<unknown>` to keep the engine free of MCP SDK types. The cast is at the leaf package (nodes-mcp) where the SDK is a direct dependency — safe and documented.
- **Prefix stripping handles both formats** — `serverName__rawToolName` becomes `rawToolName`; plain `rawToolName` (no `__`) passes through unchanged. This matches the plan requirement and prevents breakage if a caller passes an unambiguous tool name directly.
- **vitest.config.ts added to nodes-mcp** — The package previously had no test infrastructure. A minimal config (node environment, include pattern) is sufficient; no coverage thresholds needed here as that's tracked at the engine package level.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed MCP SDK constructor mocks to be constructable**
- **Found during:** Task 2 (McpClientManager tests)
- **Issue:** First mock attempt used `vi.fn().mockImplementation(() => ({}))` (arrow function) — arrow functions cannot be used as constructors with `new` in JavaScript; `new StdioClientTransport({...})` threw `TypeError: () => ({}) is not a constructor`
- **Fix:** Changed to `vi.fn().mockImplementation(function(this) { return {...} })` (regular function keyword). Also switched from `vi.mocked(Client).toHaveBeenCalledTimes()` to a closure counter variable since `vi.mocked()` cannot spy on plain mock functions returned from factory.
- **Files modified:** `packages/nodes-mcp/src/__tests__/McpClientManager.test.ts`
- **Verification:** All 6 McpClientManager tests pass; `pnpm test` exits 0
- **Committed in:** `99bb2e7` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - Bug)
**Impact on plan:** Fix was required for test correctness. No scope change.

## Issues Encountered

The MCP SDK mock required two iterations to work correctly — the first approach used arrow function implementations for constructor mocks which is not valid JavaScript (arrow functions lack the `[[Construct]]` internal method). Resolved by switching to regular function expressions. The `vi.mocked()` spy approach also didn't apply since the factory returns a plain (non-vi.fn()) function; switched to closure counter tracking.

## User Setup Required

None — no external service configuration required. Tests use fully mocked MCP SDK.

## Next Phase Readiness

- `McpToolNode` is production-ready: connects to MCP server, calls tool, returns result as NodeResult
- `registerMcpNodes(registry)` fully wired — consumers call this once to add `mcp_tool` support
- `TenantContext.mcp` integration verified via tests — developers set `McpClientManager` instance on context
- Plan 03-03 (MCP Server Adapter) can proceed — nodes-mcp package is stable and building clean

---
*Phase: 03-mcp-integration*
*Completed: 2026-02-22*

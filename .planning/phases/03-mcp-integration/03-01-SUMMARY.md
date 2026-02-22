---
phase: 03-mcp-integration
plan: 01
subsystem: mcp
tags: [mcp, model-context-protocol, nodes-mcp, workspace-package, client-pool, tenant-isolation]

# Dependency graph
requires:
  - phase: 01-security-hardening-reliability
    provides: TenantContext interface pattern, adapter field pattern (http, providers, storage)
  - phase: 02-test-coverage-documentation
    provides: Stable engine API surface, tsdown build config, workspace package structure
provides:
  - "@f8synapse/nodes-mcp workspace package scaffold with McpClientManager"
  - "IMcpClientManager interface in engine (no MCP SDK coupling)"
  - "TenantContext.mcp optional field for per-tenant MCP client pool"
  - "Per-tenant lazy-connect MCP client pool: getClient(), listPrefixedTools(), closeAll()"
affects: [03-02-PLAN.md, 03-03-PLAN.md]

# Tech tracking
tech-stack:
  added: ["@modelcontextprotocol/sdk@^1.26.0 (nodes-mcp dep only)"]
  patterns:
    - "Separate workspace package for heavy SDK deps (mirrors nodes-ai pattern)"
    - "IMcpClientManager interface in engine for zero-coupling type safety"
    - "Per-tenant lazy-connect pool: Map<serverName, {client, tools}>"
    - "Tool name prefixing: serverName__toolName stored on first listTools() call"

key-files:
  created:
    - packages/nodes-mcp/package.json
    - packages/nodes-mcp/tsconfig.json
    - packages/nodes-mcp/tsdown.config.ts
    - packages/nodes-mcp/src/McpClientManager.ts
    - packages/nodes-mcp/src/index.ts
  modified:
    - packages/engine/src/engine/types.ts
    - packages/engine/src/index.ts

key-decisions:
  - "IMcpClientManager defined in engine/types.ts with no MCP SDK imports — getClient returns Promise<unknown> to avoid SDK type coupling"
  - "McpClientManager implements IMcpClientManager from @f8synapse/engine — nodes-mcp depends on engine, not the other way"
  - "@modelcontextprotocol/sdk@^1.26.0 pinned to v1 stable — v2 pre-alpha on main branch as of Feb 2026"
  - "registerMcpNodes() is a placeholder in 03-01 — McpToolNode registration deferred to 03-02"

patterns-established:
  - "Pattern: Separate leaf package (nodes-mcp) holds heavy SDK; engine stays dependency-free"
  - "Pattern: Per-tenant McpClientManager on TenantContext mirrors existing http/providers/storage adapters"
  - "Pattern: Tool names prefixed serverName__toolName to prevent namespace collisions across MCP servers"

requirements-completed: [MCP-02, MCP-06]

# Metrics
duration: 2min
completed: 2026-02-22
---

# Phase 03 Plan 01: nodes-mcp Scaffold and McpClientManager Summary

**@f8synapse/nodes-mcp workspace package with per-tenant lazy-connect MCP client pool and engine IMcpClientManager interface — engine has zero @modelcontextprotocol/sdk coupling**

## Performance

- **Duration:** ~2 min
- **Started:** 2026-02-22T03:16:11Z
- **Completed:** 2026-02-22T03:18:16Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments

- Created `@f8synapse/nodes-mcp` workspace package following `nodes-ai` template (ESM+CJS+types, publint clean)
- Implemented `McpClientManager`: per-tenant lazy-connect pool with `getClient()`, `listPrefixedTools()`, `closeAll()` — uses `@modelcontextprotocol/sdk` `Client` + `StdioClientTransport`
- Added `IMcpClientManager` interface to `packages/engine/src/engine/types.ts` with zero MCP SDK imports; `TenantContext.mcp?: IMcpClientManager` field added
- `IMcpClientManager` exported from `@f8synapse/engine` public API
- Engine package maintains zero transitive dependency on `@modelcontextprotocol/sdk` (MCP-06 preserved)

## Task Commits

Each task was committed atomically:

1. **Task 1: Scaffold @f8synapse/nodes-mcp package and implement McpClientManager** - `7e8f58b` (feat)
2. **Task 2: Add IMcpClientManager interface to engine TenantContext** - `cdd8c61` (feat)

**Plan metadata:** (this commit)

## Files Created/Modified

- `packages/nodes-mcp/package.json` - Package manifest; @modelcontextprotocol/sdk@^1.26.0 as direct dep
- `packages/nodes-mcp/tsconfig.json` - TypeScript config (identical to nodes-ai)
- `packages/nodes-mcp/tsdown.config.ts` - Build config: ESM+CJS+dts, publint enabled
- `packages/nodes-mcp/src/McpClientManager.ts` - Per-tenant lazy-connect MCP client pool; implements IMcpClientManager
- `packages/nodes-mcp/src/index.ts` - Public API: McpClientManager, ServerParams, registerMcpNodes (placeholder)
- `packages/engine/src/engine/types.ts` - IMcpClientManager interface added; TenantContext.mcp field added
- `packages/engine/src/index.ts` - IMcpClientManager added to type exports

## Decisions Made

- **IMcpClientManager uses `Promise<unknown>` for getClient return** — engine cannot reference MCP SDK `Client` type without importing the SDK; `McpClientManager.getClient()` returns `Promise<Client>` which satisfies `Promise<unknown>`.
- **McpClientManager implements IMcpClientManager** — import direction is nodes-mcp → engine (safe); engine never imports from nodes-mcp.
- **@modelcontextprotocol/sdk v1.26.0 (not v2)** — v2 split-package architecture is pre-alpha on main branch; v1 is stable and production-ready.
- **registerMcpNodes() is a placeholder** — McpToolNode will be implemented and registered in plan 03-02.

## Deviations from Plan

None — plan executed exactly as written. Both tasks completed without auto-fixes needed. The order of implementation (engine types written before nodes-mcp build) was a natural dependency resolution, not a deviation.

## Issues Encountered

None. The build pipeline worked on first attempt for both packages.

## User Setup Required

None — no external service configuration required. `@modelcontextprotocol/sdk` installs automatically via `pnpm install`.

## Next Phase Readiness

- `McpClientManager` is ready for `McpToolNode` (plan 03-02) to use via `tenantContext.mcp.getClient()`
- `TenantContext.mcp` field is typed and exported — consumers can inject `McpClientManager` instances
- `registerMcpNodes(registry)` placeholder is ready to receive `McpToolNode` registration in 03-02
- Engine is completely free of MCP SDK dependency — plan 03-03 (server adapter) will also stay in nodes-mcp

---
*Phase: 03-mcp-integration*
*Completed: 2026-02-22*

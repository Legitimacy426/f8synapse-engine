---
phase: 06-security-reliability-gap-closure
plan: 02
subsystem: security
tags: [mcp, subprocess, allowlist, security, command-injection]

# Dependency graph
requires:
  - phase: 03-mcp-integration
    provides: McpClientManager with StdioClientTransport subprocess spawning
provides:
  - McpClientManager with optional subprocess command allowlist enforcement
  - Configurable deny-all, open-policy, and selective-permit subprocess security postures
affects: [nodes-mcp, mcp-integration, security-hardening]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "null sentinel for 'feature not configured' vs Set([]) for 'deny all' — avoids conflating missing config with restrictive config"
    - "Allowlist check before StdioClientTransport construction — prevents subprocess spawn on rejection path"
    - "Optional constructor parameter with backward-compatible default — feature addition without breaking existing callers"

key-files:
  created: []
  modified:
    - packages/nodes-mcp/src/McpClientManager.ts
    - packages/nodes-mcp/src/__tests__/McpClientManager.test.ts

key-decisions:
  - "[06-02]: McpClientManager allowedCommands=undefined → null sentinel (open policy), [] → Set([]) (deny all) — null vs empty-Set distinction prevents silent misconfig"
  - "[06-02]: Allowlist check placed after cache lookup — already-connected clients bypass redundant check; security boundary is at first-connect time"
  - "[06-02]: Error message includes [...this.allowedCommands].join() — spread safe after !== null guard; aids operator debugging"

patterns-established:
  - "Sentinel null pattern: null = unconfigured (permissive default), Set([]) = configured but empty (restrictive) — use for any optional allowlist/denylist"

requirements-completed: [SEC-04]

# Metrics
duration: 4min
completed: 2026-02-22
---

# Phase 06 Plan 02: MCP Subprocess Command Allowlist Summary

**Configurable subprocess command allowlist added to McpClientManager — null open-policy default preserves backward compatibility; Set([]) deny-all blocks all commands; populated Set restricts to listed commands only**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-02-22T09:53:00Z
- **Completed:** 2026-02-22T09:57:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- Added `allowedCommands: Set<string> | null` field to McpClientManager with null sentinel distinguishing "no allowlist" from "empty allowlist"
- Optional constructor parameter `allowedCommands?: string[]` preserves zero-arg construction — all existing callers unaffected
- Allowlist check fires before StdioClientTransport subprocess spawn; after existing cache check (no redundant check on reconnect)
- Error message includes the rejected command name and full list of permitted commands for operator debugging
- 5 new regression tests: rejection, approval, backward-compat (zero-arg), deny-all (empty array), and error message content

## Task Commits

Each task was committed atomically:

1. **Task 1: Add allowedCommands constructor parameter and enforcement** - `0073ae0` (feat)
2. **Task 2: Add allowlist enforcement tests for McpClientManager** - `5c58aed` (test)

## Files Created/Modified

- `packages/nodes-mcp/src/McpClientManager.ts` - Added `allowedCommands` field, optional constructor param, and pre-spawn allowlist guard in `getClient()`
- `packages/nodes-mcp/src/__tests__/McpClientManager.test.ts` - Added `describe('command allowlist')` block with 5 regression tests

## Decisions Made

- `null` sentinel distinguishes "no allowlist configured" (open policy) from `new Set([])` (deny all) — a `boolean` flag would not capture the three-state distinction
- Cache lookup runs before allowlist check — an already-connected client is trusted (security is enforced at first-connect time); redundant check on cache-hit would be useless overhead
- Error message uses `[...this.allowedCommands].join(', ')` — spread is safe after `!== null` guard and gives operators an actionable list of permitted commands

## Deviations from Plan

None — plan executed exactly as written.

## Issues Encountered

Pre-existing TypeScript errors in `McpServerAdapter.ts` and `McpToolNode.ts` (unrelated to this plan's changes) were discovered during `tsc --noEmit`. These do not affect test execution — all 27 tests pass. Logged to deferred-items for Phase 06-03.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

- SEC-04 gap closed: McpClientManager now supports a configurable subprocess command allowlist
- Operators can instantiate `new McpClientManager(['npx', 'uvx'])` to restrict which binaries MCP server configs may spawn
- Pre-existing TS type errors in nodes-mcp (McpServerAdapter, McpToolNode) remain — deferred for separate plan

---
*Phase: 06-security-reliability-gap-closure*
*Completed: 2026-02-22*

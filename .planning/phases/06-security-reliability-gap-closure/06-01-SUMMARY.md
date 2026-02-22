---
phase: 06-security-reliability-gap-closure
plan: 01
subsystem: security
tags: [ssrf, a2a, validateURL, SSRFError, nodes-a2a]

# Dependency graph
requires:
  - phase: 01-security-hardening-reliability
    provides: validateURL and SSRFError in @f8synapse/engine (security.ts)
  - phase: 04-a2a-agent-interoperability
    provides: A2AClientManager with IA2AClientManager interface
provides:
  - SSRF-guarded A2AClientManager.getClient() blocking private IPs and metadata endpoints
  - 6 SSRF regression tests for A2AClientManager
affects: [nodes-a2a, a2a integration consumers]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "SSRF guard as FIRST operation in getClient() — before cache lookup to eliminate bypass window"
    - "Re-throw SSRFError as descriptive Error with 'A2A agent URL blocked by SSRF protection:' prefix"

key-files:
  created:
    - packages/nodes-a2a/src/__tests__/A2AClientManager.test.ts
  modified:
    - packages/nodes-a2a/src/A2AClientManager.ts

key-decisions:
  - "SSRF guard runs before cache.get() — prevents previously-cached malicious URL from bypassing validation on second call"
  - "SSRFError re-thrown as generic Error with prefix 'A2A agent URL blocked by SSRF protection:' — consistent with manager class throw pattern (not NodeResult like HttpRequestNode)"

patterns-established:
  - "Pre-cache SSRF validation: validateURL() must precede any Map.get(url) in client managers"

requirements-completed: [A2A-03, SEC-04]

# Metrics
duration: 4min
completed: 2026-02-22
---

# Phase 06 Plan 01: A2A SSRF Integration Gap Closure Summary

**SSRF guard added to A2AClientManager.getClient() using validateURL() pre-cache, with 6 regression tests covering metadata endpoints, RFC 1918 ranges, localhost, and validation order**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-02-22T09:52:37Z
- **Completed:** 2026-02-22T09:53:39Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- A2AClientManager.getClient() now blocks private IPs, localhost, and cloud metadata endpoints (169.254.169.254) before any network access
- SSRF validation placed as the FIRST operation — before the cache lookup — eliminating the bypass window where a cached malicious URL could escape validation
- 6 regression tests confirm metadata endpoint, RFC 1918 ranges (10.x, 192.168.x), localhost, public URL pass-through, and pre-cache ordering
- All 45 nodes-a2a tests pass

## Task Commits

Each task was committed atomically:

1. **Task 1: Add SSRF validation to A2AClientManager.getClient()** - `add81ab` (feat)
2. **Task 2: Add SSRF regression tests for A2AClientManager** - `380e9e4` (test)

## Files Created/Modified
- `packages/nodes-a2a/src/A2AClientManager.ts` - Added `import { validateURL, SSRFError }` and SSRF guard block as first operation in `getClient()`
- `packages/nodes-a2a/src/__tests__/A2AClientManager.test.ts` - New test file with 6 SSRF regression tests using vi.hoisted() mock pattern

## Decisions Made
- SSRF guard runs before `cache.get(baseUrl)` — placing it after would allow a previously-cached malicious URL to bypass validation on repeat calls
- SSRFError is caught and re-thrown as a plain `Error` with prefix `"A2A agent URL blocked by SSRF protection:"` — A2AClientManager is a manager class that throws (unlike HttpRequestNode which returns NodeResult)

## Deviations from Plan

None — plan executed exactly as written.

## Issues Encountered
- Pre-existing TypeScript errors in `A2AAgentNode.ts`, `StorageManagerTaskStore.ts`, and `WorkflowAgentExecutor.test.ts` caused `tsc --noEmit` to report failures on those files. These are out-of-scope pre-existing issues. `A2AClientManager.ts` itself has no type errors (confirmed via targeted grep). Logged to deferred items.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- A2A SSRF integration gap (A2A-03/SEC-04) from v1.0 audit is closed
- Ready for Phase 06 Plan 02: URL allowlist enforcement
- Ready for Phase 06 Plan 03: rate limiting integration

---
*Phase: 06-security-reliability-gap-closure*
*Completed: 2026-02-22*

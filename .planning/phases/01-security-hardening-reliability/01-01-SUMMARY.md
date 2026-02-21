---
phase: 01-security-hardening-reliability
plan: 01
subsystem: security
tags: [isolated-vm, sandbox, uuid, crypto, openrouter, rce-prevention]

# Dependency graph
requires: []
provides:
  - "AgentNode tool execution sandboxed via isolated-vm with SandboxViolationError"
  - "Cryptographically secure UUID generation via crypto.randomUUID()"
  - "No hardcoded NEXT_PUBLIC_APP_URL or Vercel fallback URLs in any package"
  - "getOpenRouterHeaders() helper for configurable HTTP-Referer from TenantContext"
affects: [02-schema-migration, 03-reliability, 04-mcp-a2a, 05-observability]

# Tech tracking
tech-stack:
  added: [isolated-vm (peerDependency, optional)]
  patterns:
    - "Sandbox execution: all user-provided code runs in isolated-vm, never new Function()"
    - "SandboxViolationError: structured error with attempted/blocked/reason/suggestion fields"
    - "Configurable OpenRouter headers: read from tenantContext.metadata.properties.appUrl or httpReferer, omit if not set"
    - "Secure ID generation: crypto.randomUUID() exclusively, no Math.random() for IDs"

key-files:
  created: []
  modified:
    - packages/nodes-ai/src/nodes/ai/AgentNode.ts
    - packages/nodes-ai/src/nodes/ai/LlmNode.ts
    - packages/nodes-ai/package.json
    - packages/engine/src/utils/uuid.ts
    - packages/engine/src/engine/providers/FallbackAwareProvider.ts
    - packages/engine/src/engine/providers/openrouter.ts

key-decisions:
  - "AgentNode never falls back to new Function() — isolated-vm is mandatory, hard error if not installed"
  - "SandboxViolationError includes 'What to do instead' suggestion for developer UX"
  - "HTTP-Referer for OpenRouter is omitted entirely when not configured — OpenRouter does not require it"
  - "getSecret() takes a single key argument (matches ISecretsAdapter interface) — prior two-arg calls were wrong"
  - "sandboxMemoryMB (128MB default) and sandboxTimeoutMs (5000ms default) are configurable via AgentConfigSchema"

patterns-established:
  - "Sandbox pattern: import isolated-vm dynamically, hard-fail with install instructions if missing"
  - "OpenRouter header pattern: getOpenRouterHeaders(tenantContext) helper returns {} when no referer configured"

requirements-completed: [SEC-01, SEC-02, SEC-05]

# Metrics
duration: 5min
completed: 2026-02-21
---

# Phase 1 Plan 01: Security Vulnerabilities — RCE, Predictable IDs, Hardcoded URLs Summary

**AgentNode tool execution sandboxed via isolated-vm with SandboxViolationError, crypto.randomUUID() replacing Math.random(), and all NEXT_PUBLIC_APP_URL / Vercel branding removed from 6 files**

## Performance

- **Duration:** 5 min
- **Started:** 2026-02-21T02:41:42Z
- **Completed:** 2026-02-21T02:46:41Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- Eliminated RCE vector: AgentNode tool implementations now execute inside isolated-vm (SEC-01), with a hard failure if isolated-vm is not installed — no fallback to new Function() ever
- Replaced predictable Math.random() UUID generation with crypto.randomUUID() from node:crypto (SEC-02)
- Removed all 8 occurrences of NEXT_PUBLIC_APP_URL and the hardcoded nextjs-engine.vercel.app fallback across 4 files (SEC-05); HTTP-Referer is now configurable via TenantContext.metadata or omitted entirely
- Added SandboxViolationError with attempted/blocked/reason/toolName/suggestion fields for developer-friendly error messages

## Task Commits

1. **Task 1: Sandbox AgentNode tool execution with isolated-vm and replace UUID generation** - `a65fa7d` (feat)
2. **Task 2: Remove hardcoded NEXT_PUBLIC_APP_URL from all provider files** - `18173a9` (feat)

## Files Created/Modified

- `packages/nodes-ai/src/nodes/ai/AgentNode.ts` - SandboxViolationError class, executeSandboxedTool() method, getOpenRouterHeaders() helper, sandboxMemoryMB/sandboxTimeoutMs config, fixed getSecret() calls
- `packages/nodes-ai/src/nodes/ai/LlmNode.ts` - getOpenRouterHeaders() helper, removed NEXT_PUBLIC_APP_URL, updated X-Title branding, fixed getSecret() calls
- `packages/nodes-ai/package.json` - Added isolated-vm ^5.0.0 as optional peerDependency
- `packages/engine/src/utils/uuid.ts` - Replaced Math.random() implementation with crypto.randomUUID() from node:crypto
- `packages/engine/src/engine/providers/FallbackAwareProvider.ts` - Removed HTTP-Referer header, updated X-Title branding
- `packages/engine/src/engine/providers/openrouter.ts` - Removed HTTP-Referer header, updated X-Title branding

## Decisions Made

- AgentNode never falls back to new Function() even if isolated-vm is missing — security is non-negotiable, throw clear install error instead
- SandboxViolationError includes a "What to do instead" suggestion to help developers fix their tool implementations without guessing
- HTTP-Referer header omitted entirely when not configured in TenantContext — OpenRouter does not require it; do not default to any URL
- getOpenRouterHeaders() reads from tenantContext.metadata.properties.appUrl or httpReferer — embedding developers set this via TenantContext, not env vars

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed getSecret() two-arg calls to match single-arg ISecretsAdapter interface**
- **Found during:** Task 2 (LlmNode.ts, AgentNode.ts)
- **Issue:** Original code passed (tenantId, apiKeyName) to secretsAdapter.getSecret(), but the actual interface signature is getSecret(key: string). The tenantId is already scoped into the adapter at construction time.
- **Fix:** Updated all getSecret() calls in AgentNode.ts and LlmNode.ts to pass only the key name
- **Files modified:** packages/nodes-ai/src/nodes/ai/AgentNode.ts, packages/nodes-ai/src/nodes/ai/LlmNode.ts
- **Verification:** Both packages build cleanly with no TypeScript errors
- **Committed in:** 18173a9 (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 — bug in API call signature)
**Impact on plan:** The two-arg getSecret() call would have caused TypeScript errors at build time. Auto-fix was necessary for compilation.

## Issues Encountered

None — both builds completed cleanly on first attempt.

## User Setup Required

None — no external service configuration required. Developers configure HTTP-Referer for OpenRouter via TenantContext.metadata.properties.appUrl if desired; it defaults to omitted.

## Next Phase Readiness

- RCE, predictable IDs, and URL leakage vulnerabilities are eliminated — engine is safer to publish
- Plan 02 (schema migration) can proceed without SEC-01/SEC-02/SEC-05 blockers
- isolated-vm is declared as optional peerDependency — consuming apps that don't use AgentNode are not forced to install it

---
*Phase: 01-security-hardening-reliability*
*Completed: 2026-02-21*

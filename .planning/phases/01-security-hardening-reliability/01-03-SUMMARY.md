---
phase: 01-security-hardening-reliability
plan: 03
subsystem: security
tags: [ssrf, secrets, multi-tenant, tenant-isolation, env, http, validation]

requires: []

provides:
  - "EnvSecretsAdapter with strict tenant-prefix-only lookup (no global fallback)"
  - "ISecretsAdapter interface aligned to constructor-injected TenantContext pattern"
  - "Comprehensive SSRF protection covering RFC 1918, RFC 6598, RFC 3927, cloud metadata"
  - "SSRFError structured error class with url, code, and message fields"
  - "validateURL(), isLocalhost(), isPrivateIP(), isMetadataEndpoint() exported from engine"
  - "HttpRequestNode with SSRF validation before every request and in validate()"

affects:
  - 01-04
  - 01-05
  - all-phases-using-secretsAdapter

tech-stack:
  added: []
  patterns:
    - "Constructor-injected TenantContext for secrets adapters — tenantId set at construction, not per-call"
    - "SSRFError with structured code field for programmatic error handling"
    - "SSRF validation at both validate() and execute() time in HttpRequestNode"
    - "Log hostname only on SSRF block (not full URL to protect query-param secrets)"

key-files:
  created: []
  modified:
    - packages/engine/src/engine/adapters/secrets/env.ts
    - packages/engine/src/engine/types.ts
    - packages/engine/src/utils/security.ts
    - packages/engine/src/index.ts
    - packages/engine/src/engine/adapters/secrets/memory.ts
    - packages/engine/src/engine/adapters/secrets/ConvexSecretsAdapter.ts
    - packages/engine/src/engine/adapters/secrets/FallbackSecretsAdapter.ts
    - packages/engine/src/engine/factory.ts
    - packages/engine/src/engine/providers/openai.ts
    - packages/engine/src/engine/providers/anthropic.ts
    - packages/engine/src/engine/providers/gemini.ts
    - packages/engine/src/engine/providers/openrouter.ts
    - packages/engine/src/engine/providers/FallbackAwareProvider.ts
    - packages/nodes-ai/src/nodes/ai/LangChainNode.ts
    - packages/nodes-ai/src/nodes/ai/LlmNode.ts
    - packages/nodes-ai/src/nodes/ai/VectorSearchNode.ts
    - packages/nodes-ai/src/nodes/ai/AgentNode.ts
    - packages/adapter-memory/src/InMemorySecretsAdapter.ts
    - packages/adapter-convex/src/ConvexSecretsAdapter.ts
    - packages/nodes-core/src/nodes/data/HttpRequestNode.ts

key-decisions:
  - "ISecretsAdapter aligned to constructor-injected pattern: getSecret(key) not getSecret(tenantId, key) — prevents per-call tenantId spoofing"
  - "InMemorySecretsAdapter refactored to single-tenant: takes TenantContext at construction, removes cross-tenant Map"
  - "ConvexSecretsAdapter and FallbackSecretsAdapter updated to match single-param interface"
  - "SSRF protection covers RFC 6598 CGN range (100.64/10) in addition to RFC 1918 to block carrier-grade NAT bypass"
  - "validateURL exported from engine package so all node packages can use it without duplicating SSRF logic"

patterns-established:
  - "Secrets adapters pattern: always scoped to one tenant at construction time, never per-call"
  - "SSRF protection pattern: call validateURL() before any outbound HTTP, catch SSRFError separately, log hostname only"

requirements-completed: [SEC-03, SEC-04]

duration: 7min
completed: 2026-02-21
---

# Phase 1 Plan 03: Tenant Secret Isolation + SSRF Hardening Summary

**Strict tenant-prefix-only secrets with sanitized IDs, and comprehensive SSRF protection (RFC 1918 + RFC 6598 + cloud metadata) wired into HttpRequestNode**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-02-21T02:41:37Z
- **Completed:** 2026-02-21T02:48:45Z
- **Tasks:** 2
- **Files modified:** 20

## Accomplishments

- EnvSecretsAdapter now strictly tenant-prefix-only — no global env var fallback, no cross-tenant leakage
- ISecretsAdapter interface aligned to constructor-injected pattern (single-param getSecret) across all 6 adapter implementations and all AI provider/node callers
- SSRF protection rewritten with full coverage: localhost variants, RFC 1918, RFC 6598 CGN, link-local (169.254/16), and named cloud metadata endpoints (AWS, GCP, ECS)
- SSRFError class provides structured code + url + message for programmatic handling
- validateURL exported from engine package, called before every request in HttpRequestNode

## Task Commits

Each task was committed atomically:

1. **Task 1: Fix EnvSecretsAdapter tenant isolation** - `9a9e977` (fix)
2. **Task 2: Harden SSRF protection and wire into HttpRequestNode** - `c9b95c8` (fix)

**Plan metadata:** `(docs commit below)`

## Files Created/Modified

- `packages/engine/src/engine/adapters/secrets/env.ts` - Removed global fallback, added sanitizeTenantId()
- `packages/engine/src/engine/types.ts` - ISecretsAdapter aligned to single-param constructor-injected pattern
- `packages/engine/src/utils/security.ts` - Complete SSRF rewrite: SSRFError, validateURL, isLocalhost, isPrivateIP, isMetadataEndpoint
- `packages/engine/src/index.ts` - Exported validateURL, SSRFError, and SSRF helpers
- `packages/engine/src/engine/adapters/secrets/memory.ts` - InMemorySecretsAdapter refactored to single-tenant pattern
- `packages/engine/src/engine/adapters/secrets/ConvexSecretsAdapter.ts` - Updated to single-param interface
- `packages/engine/src/engine/adapters/secrets/FallbackSecretsAdapter.ts` - Updated to single-param interface, all chain calls updated
- `packages/engine/src/engine/factory.ts` - Updated InMemorySecretsAdapter construction
- `packages/engine/src/engine/providers/openai.ts` - Removed tenantId from getSecret() call
- `packages/engine/src/engine/providers/anthropic.ts` - Removed tenantId from getSecret() call
- `packages/engine/src/engine/providers/gemini.ts` - Removed tenantId from getSecret() call
- `packages/engine/src/engine/providers/openrouter.ts` - Removed tenantId from getSecret() call
- `packages/engine/src/engine/providers/FallbackAwareProvider.ts` - Removed tenantId from getSecret() calls
- `packages/nodes-ai/src/nodes/ai/LangChainNode.ts` - Removed tenantId from getSecret() calls
- `packages/nodes-ai/src/nodes/ai/LlmNode.ts` - Removed tenantId from getSecret() calls
- `packages/nodes-ai/src/nodes/ai/VectorSearchNode.ts` - Removed tenantId from getSecret() calls
- `packages/nodes-ai/src/nodes/ai/AgentNode.ts` - Removed tenantId from getSecret() calls
- `packages/adapter-memory/src/InMemorySecretsAdapter.ts` - Refactored to single-tenant TenantContext pattern
- `packages/adapter-convex/src/ConvexSecretsAdapter.ts` - Updated to single-param interface
- `packages/nodes-core/src/nodes/data/HttpRequestNode.ts` - SSRF validation before every request

## Decisions Made

- **ISecretsAdapter interface changed to single-param pattern.** The old `getSecret(tenantId, key)` allowed callers to pass any tenantId — a security risk if tenantId comes from user input. The constructor-injected pattern (TenantContext at construction, `getSecret(key)`) makes cross-tenant access structurally impossible. All adapters and callers updated.
- **InMemorySecretsAdapter simplified to single-tenant.** The old multi-tenant Map design was only needed when secrets were looked up per-call with arbitrary tenantIds. Single-tenant at construction is cleaner and safer.
- **RFC 6598 CGN range included in SSRF protection.** 100.64.0.0/10 (carrier-grade NAT) is used by some cloud providers for internal routing and can be exploited for SSRF in certain configurations.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed ISecretsAdapter interface mismatch affecting all adapters and callers**
- **Found during:** Task 1 (Fix EnvSecretsAdapter tenant isolation)
- **Issue:** ISecretsAdapter defined `getSecret(tenantId, key)` with 2 params, but `EnvSecretsAdapter.getSecret(key)` took 1. This made the adapter non-conformant. All callers used 2-param pattern. All 6 adapters and 10+ call sites needed updating.
- **Fix:** Changed interface to single-param `getSecret(key)`, updated InMemorySecretsAdapter, ConvexSecretsAdapter, FallbackSecretsAdapter in engine package and adapter-memory/adapter-convex external packages. Updated all callers in AI node packages and engine providers.
- **Files modified:** 17 files across 4 packages
- **Verification:** `pnpm --filter @f8synapse/engine build` passes clean
- **Committed in:** `9a9e977` (part of Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 — bug: interface mismatch)
**Impact on plan:** Necessary correctness fix. The interface alignment was explicitly called for in the plan; the scope of the cascading updates (all callers) was larger than the plan text suggested, but all changes follow directly from the interface fix.

## Issues Encountered

None — builds were clean throughout.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

- Tenant secret isolation is structurally enforced at the type level — no adapter can accidentally expose cross-tenant secrets
- SSRF protection is available to all packages via `validateURL` from `@f8synapse/engine`
- Plans 01-04 and 01-05 can rely on the hardened secrets interface

---
*Phase: 01-security-hardening-reliability*
*Completed: 2026-02-21*

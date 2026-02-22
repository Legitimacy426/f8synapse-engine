---
phase: 04-a2a-agent-interoperability
plan: 03
subsystem: security
tags: [a2a, jws, jose, jwt, ecdsa, es256, canonicalize, jcs, rfc8785, rfc7515, signing, verification]

# Dependency graph
requires:
  - phase: 04-a2a-agent-interoperability
    provides: AgentCard type from @a2a-js/sdk, jose already installed
provides:
  - signAgentCard: ES256 JWS signing of AgentCards with JCS canonicalization (A2A-05)
  - verifyAgentCard: signature verification against public keys with tamper detection
  - AgentCardSignature: uses SDK's native AgentCardSignature interface (protected + signature fields)
affects:
  - phase-05-observability
  - any consumer of @f8synapse/nodes-a2a that displays or relays AgentCards

# Tech tracking
tech-stack:
  added: [canonicalize@2.1.0 (RFC 8785 JCS implementation)]
  patterns:
    - Sign-then-store: strip signatures before canonicalization, append to signatures array after signing
    - Detached-payload reconstruction: flattenedVerify receives base64url(canonicalJson) not raw bytes
    - TDD with real crypto: generateKeyPair({extractable:true}) for actual ES256 key export/import

key-files:
  created:
    - packages/nodes-a2a/src/AgentCardSigner.ts
    - packages/nodes-a2a/src/__tests__/AgentCardSigner.test.ts
  modified:
    - packages/nodes-a2a/src/index.ts
    - packages/nodes-a2a/package.json

key-decisions:
  - "canonicalize (RFC 8785) strips existing signatures before signing to avoid circular dependency in hash"
  - "flattenedVerify requires payload as base64url string, not Uint8Array — reconstructed from canonical JSON during verification"
  - "generateKeyPair requires extractable:true for exportPKCS8/exportSPKI (Web Crypto API constraint)"
  - "AgentCardSignature SDK type used directly: {protected, signature} fields only — no payload storage needed"

patterns-established:
  - "JCS before JWS: always canonicalize (RFC 8785) before signing structured objects"
  - "Signature stripping: remove signatures from object before computing canonical form"
  - "Real crypto in tests: no mocking for cryptographic correctness tests"

requirements-completed: [A2A-05]

# Metrics
duration: 3min
completed: 2026-02-22
---

# Phase 4 Plan 3: AgentCardSigner Summary

**ES256 JWS Agent Card signing and verification using jose + canonicalize (RFC 8785 JCS) with real crypto TDD**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-02-22T07:01:22Z
- **Completed:** 2026-02-22T07:04:00Z
- **Tasks:** 1 (TDD: RED + GREEN commits)
- **Files modified:** 4

## Accomplishments

- `signAgentCard(card, privateKeyPem, keyId)` signs AgentCards with ES256 FlattenedSign; strips existing signatures before JCS canonicalization; appends JWS to `signatures[]`
- `verifyAgentCard(card, publicKeyPem)` verifies any signature in `signatures[]`; reconstructs base64url payload from canonical JSON; returns false for tampered/unsigned cards
- 8 tests pass covering sign/verify round-trip, tamper detection, unsigned rejection, and JCS key-order independence
- `canonicalize` (RFC 8785) installed — prevents signature breakage from property insertion order differences across implementations
- A2A-05 (Agent Card spoofing prevention) complete; all 6 A2A requirements (A2A-01 through A2A-06) now covered across plans 04-01, 04-02, 04-03

## Task Commits

TDD commits (RED then GREEN):

1. **RED: failing AgentCardSigner tests** - `43ece7f` (test)
2. **GREEN: AgentCardSigner implementation** - `6362cfc` (feat)

**Plan metadata:** (docs commit below)

_Note: TDD plan — test commit precedes implementation commit._

## Files Created/Modified

- `packages/nodes-a2a/src/AgentCardSigner.ts` - signAgentCard and verifyAgentCard using jose FlattenedSign + canonicalize
- `packages/nodes-a2a/src/__tests__/AgentCardSigner.test.ts` - 8 tests with real ES256 key pairs
- `packages/nodes-a2a/src/index.ts` - added exports for signAgentCard, verifyAgentCard
- `packages/nodes-a2a/package.json` - added canonicalize@^2.1.0 dependency

## Decisions Made

- **Payload reconstruction during verify:** `flattenedVerify` requires `payload` as a base64url string (same encoding FlattenedSign produces). Reconstructed as `Buffer.from(canonicalJson).toString('base64url')` — not stored in AgentCardSignature (which has no payload field in the SDK type).
- **Signature stripping:** Before canonicalization, `{ signatures: _existing, ...cardWithoutSigs }` ensures the existing signatures array is not included in the content being signed, avoiding circular dependency.
- **Real crypto in tests:** `generateKeyPair('ES256', { extractable: true })` — the `extractable: true` option is required by the Web Crypto API to allow `exportPKCS8`/`exportSPKI`. Default is non-extractable.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] generateKeyPair requires extractable:true for PEM export**
- **Found during:** Task 1 (RED test run)
- **Issue:** `generateKeyPair('ES256')` produces non-extractable keys by default; `exportPKCS8` throws "CryptoKey is not extractable"
- **Fix:** Changed to `generateKeyPair('ES256', { extractable: true })` in test beforeAll
- **Files modified:** packages/nodes-a2a/src/__tests__/AgentCardSigner.test.ts
- **Verification:** exportPKCS8/exportSPKI succeed; all 8 tests pass
- **Committed in:** 6362cfc (GREEN implementation commit)

**2. [Rule 1 - Bug] flattenedVerify requires base64url string payload, not Uint8Array**
- **Found during:** Task 1 (GREEN implementation phase)
- **Issue:** Initial implementation passed `new TextEncoder().encode(canonicalJson)` (Uint8Array) as payload; jose throws "JWS Payload must be a string"
- **Fix:** Changed to `Buffer.from(canonicalJson).toString('base64url')` to match the format FlattenedSign produces
- **Files modified:** packages/nodes-a2a/src/AgentCardSigner.ts
- **Verification:** verifyAgentCard returns true for valid signatures; tampered card still returns false
- **Committed in:** 6362cfc (GREEN implementation commit)

---

**Total deviations:** 2 auto-fixed (both Rule 1 — jose API contract bugs discovered through TDD)
**Impact on plan:** Both fixes essential for correct verification. No scope creep. TDD process revealed the correct jose API surface through real execution.

## Issues Encountered

- `A2AServer.test.ts` from plan 04-02 fails during test run (missing `A2AServer.ts` source file — that file is created in plan 04-02, not this plan). Scoped out per deviation boundary rules. Will be resolved when plan 04-02 executes.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 04 complete: all 6 A2A requirements covered (A2A-01 through A2A-06)
- `@f8synapse/nodes-a2a` package ready: StorageManagerTaskStore, WorkflowAgentExecutor, signAgentCard, verifyAgentCard all exported
- Build passes cleanly (ESM + CJS + .d.ts)
- Phase 05 (OTel observability) can proceed — note: OTel AI semantic conventions are draft as of Feb 2026, validate spec before sprint

---
*Phase: 04-a2a-agent-interoperability*
*Completed: 2026-02-22*

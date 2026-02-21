---
phase: 01-security-hardening-reliability
verified: 2026-02-21T00:00:00Z
status: passed
score: 17/17 must-haves verified
re_verification: false
---

# Phase 01: Security Hardening and Reliability Verification Report

**Phase Goal:** The engine executes workflows safely — no RCE, no cross-tenant secret leakage, no state corruption under parallel load, no stale V1 schema confusion
**Verified:** 2026-02-21
**Status:** PASSED
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | AgentNode tool implementations execute inside isolated-vm sandbox, not via new Function() | VERIFIED | `executeSandboxedTool()` in AgentNode.ts:226 uses `await import('isolated-vm')`, creates `ivm.Isolate` with `memoryLimit`, runs code via `script.run(ivmContext)` — no `new Function()` anywhere in nodes-ai/ src |
| 2 | A malicious tool implementation attempting process.env access throws a detailed sandbox violation error | VERIFIED | `SandboxViolationError` class at AgentNode.ts:51 has `attempted`, `blocked`, `reason`, `toolName`, `suggestion` fields. Thrown at line 289 when forbidden globals detected |
| 3 | All execution IDs and workflow IDs use crypto.randomUUID(), not Math.random() | VERIFIED | `uuid.ts` line 1 imports `randomUUID` from `'node:crypto'`, `generateUUID()` returns `randomUUID() as UUID` — no Math.random() in uuid.ts |
| 4 | No hardcoded NEXT_PUBLIC_APP_URL or fallback Vercel URLs exist in any source file | VERIFIED | `grep -rn "NEXT_PUBLIC_APP_URL\|nextjs-engine.vercel.app" packages/` returns zero matches in source files |
| 5 | Sandbox violation errors include what was attempted, what was blocked, and why | VERIFIED | SandboxViolationError.constructor formats message with all four fields including "What to do instead" suggestion |
| 6 | Each parallel branch receives a deep copy of execution state, not a shared mutable reference | VERIFIED | ExecutionOrchestrator.ts line 943: `snapshot: structuredClone(execution) as WorkflowExecution` per branch |
| 7 | Parallel branch results merge correctly after completion without cross-branch contamination | VERIFIED | Lines 966-990: selective merge — only `nodeId` result and `nodeId_result` variable merged from each branch snapshot; `last_result` deliberately excluded |
| 8 | ParallelNode is a real implementation with synchronization, not a stub returning a message | VERIFIED | ParallelNode.ts: full implementation with `ParallelNodeConfig`, `validate()`, `execute()` returning `metadata.parallel=true`, `mergeBranchResults()` — zero matches for "marks the split point" |
| 9 | resumeFromCheckpoint preserves completed_with_errors status instead of unconditionally setting completed | VERIFIED | WorkflowEngine.ts lines 625-639: three-branch conditional — preserves 'failed', sets 'completed_with_errors' for nodeErrors, sets 'completed' only for clean runs |
| 10 | EnvSecretsAdapter only returns secrets prefixed with the requesting tenant's ID — never global env vars | VERIFIED | env.ts: `getSecret()` only looks up `${sanitizedTenantId}_${key}` — no global fallback path exists |
| 11 | Tenant A cannot read Tenant B's secrets through any code path in EnvSecretsAdapter | VERIFIED | `sanitizeTenantId()` normalizes and validates tenant prefix; `listSecrets()` filters by prefix — no cross-tenant path |
| 12 | HttpRequestNode blocks requests to private IP ranges, localhost, link-local, and cloud metadata endpoints | VERIFIED | HttpRequestNode.ts lines 59-80: `validateURL(url, { allowedDomains })` called before any fetch; security.ts has `isLocalhost`, `isPrivateIP`, `isMetadataEndpoint` covering all required ranges |
| 13 | SSRF protection produces a clear error message identifying the blocked URL and the reason | VERIFIED | `SSRFError` class has `url` and `code` fields; `validateURL()` throws with descriptive messages like "Blocked metadata endpoint: 169.254.169.254" |
| 14 | V1 workflow schema type and all V1 normalization code are removed from the codebase | VERIFIED | `grep "WorkflowDefinitionV1" packages/engine/src/types/workflow-schema.ts` returns zero matches; WorkflowEngine.ts imports `throwIfV1` not V1 type |
| 15 | A V1 workflow JSON produces a clear migration error with both human-readable and JSON patch output | VERIFIED | v1-migration.ts: `V1MigrationError` has `humanReadable` (diff-style), `jsonPatch` (RFC 6902 array), `migrationGuide` fields |
| 16 | ObservabilityManager.beforeNode() and afterNode() hooks are called by factory-wired ExecutionHooks for every node execution | VERIFIED | factory.ts lines 88-102: `orchestratorHooks.beforeNode` calls `observabilityManager.recordNodeStart`, `afterNode` calls `recordNodeComplete`; ObservabilityManager has both methods at lines 403, 439 |
| 17 | ESLint v10 is configured with typescript-eslint, eslint-plugin-security, no-eval, and no-new-func rules — and pnpm build fails if new Function(), eval(), or Math.random() for IDs appear in source | VERIFIED | `eslint.config.mjs` has `no-eval: 'error'`, `no-new-func: 'error'`, `no-implied-eval: 'error'`, `security/detect-eval-with-expression: 'error'`, Math.random `no-restricted-syntax: 'error'`; `turbo.json` build `dependsOn: ["^build", "lint"]` |

**Score:** 17/17 truths verified

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/nodes-ai/src/nodes/ai/AgentNode.ts` | Sandboxed tool execution via isolated-vm | VERIFIED | `executeSandboxedTool()` method, `SandboxViolationError` class, `sandboxMemoryMB`/`sandboxTimeoutMs` config in AgentConfigSchema |
| `packages/engine/src/utils/uuid.ts` | Cryptographically secure UUID generation | VERIFIED | `import { randomUUID } from 'node:crypto'`; `generateUUID()` returns `randomUUID() as UUID` |
| `packages/engine/src/engine/ExecutionOrchestrator.ts` | Immutable snapshot pattern for DAG parallel execution | VERIFIED | `structuredClone(execution)` per branch at line 943; selective result merge after Promise.all |
| `packages/nodes-core/src/nodes/logic/ParallelNode.ts` | Real parallel node with branch execution and synchronization | VERIFIED | Full implementation with `ParallelNodeConfig`, `validate()`, `execute()` returning parallel metadata signal, `mergeBranchResults()` |
| `packages/engine/src/engine/WorkflowEngine.ts` | Status-aware checkpoint resume | VERIFIED | Conditional status determination at lines 625-639; `completed_with_errors` set when nodeErrors present |
| `packages/engine/src/engine/adapters/secrets/env.ts` | Tenant-isolated environment secrets adapter | VERIFIED | `sanitizeTenantId()` method, strict prefix-only `getSecret()`, prefix-filtered `listSecrets()` |
| `packages/engine/src/utils/security.ts` | Comprehensive SSRF protection with private IP and metadata blocking | VERIFIED | `SSRFError`, `validateURL()`, `isLocalhost()`, `isPrivateIP()` (RFC 1918 + RFC 6598 CGN), `isMetadataEndpoint()` (including `169.254.169.254`) |
| `packages/nodes-core/src/nodes/data/HttpRequestNode.ts` | HttpRequestNode with SSRF protection integrated | VERIFIED | `validateURL(url, { allowedDomains })` called at execute() start before any network call |
| `packages/engine/src/utils/v1-migration.ts` | V1 detection and migration error utility | VERIFIED | `detectV1Workflow()`, `V1MigrationError` (humanReadable, jsonPatch, migrationGuide), `throwIfV1()` |
| `packages/engine/src/types/workflow-schema.ts` | V2-only workflow schema | VERIFIED | `WorkflowDefinitionV1` absent; V2 is the only schema type |
| `packages/engine/src/persistence/StorageManager.ts` | StorageManager without Redis/SQLite static inline imports | VERIFIED | Comments at lines 12-13 confirm lazy-loading; dynamic `await import('./RedisExecutionStore')` at line 110, `await import('./SQLiteExecutionStore')` at line 126 |
| `eslint.config.mjs` | ESLint v10 flat config with security rules | VERIFIED | `no-eval`, `no-new-func`, `no-implied-eval`, `security/detect-eval-with-expression` all set to `'error'`; Math.random restricted syntax as error |
| `packages/engine/src/engine/factory.ts` | Factory wires ObservabilityManager into orchestrator hooks | VERIFIED | `observabilityManager` read from config at line 88, hooks wired at lines 91-102, `tenantContext.observability` set for security event emission |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `AgentNode.ts` | `isolated-vm` | dynamic import with fallback error | WIRED | `await import('isolated-vm')` at line 236; hard error if not installed — no new Function() fallback |
| `uuid.ts` | `node:crypto` | `randomUUID()` | WIRED | `import { randomUUID } from 'node:crypto'` at line 1; used in `generateUUID()` |
| `HttpRequestNode.ts` | `security.ts` | `validateURL()` call before any HTTP request | WIRED | `import { validateURL, SSRFError } from '@f8synapse/engine'` at line 4; `validateURL(url, { allowedDomains })` at line 60 |
| `env.ts` | `process.env` | Tenant-prefixed lookup only, no global fallback | WIRED | `process.env[prefixedKey]` where `prefixedKey = \`${sanitizedTenantId}_${key}\`` — no fallback to `process.env[key]` |
| `WorkflowEngine.ts` | `v1-migration.ts` | `throwIfV1()` in normalizeWorkflow / executeWorkflow | WIRED | `import { throwIfV1 } from '../utils/v1-migration'` at line 3; `throwIfV1(workflow)` called at line 752 |
| `StorageManager.ts` | `IExecutionStore` | Dynamic import for Redis/SQLite stores | WIRED | `await import('./RedisExecutionStore')` and `await import('./SQLiteExecutionStore')` inside switch cases |
| `ExecutionOrchestrator.ts` | `ObservabilityManager.ts` | factory wires beforeNode/afterNode hooks | WIRED | factory.ts lines 91-99 compose observability calls with checkpoint hooks; `recordNodeStart` and `recordNodeComplete` called from hooks |
| `eslint.config.mjs` | `turbo.json` | lint task runs as part of build pipeline | WIRED | `turbo.json` build task has `"dependsOn": ["^build", "lint"]` |

---

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|----------|
| SEC-01 | 01-01 | AgentNode executes tool implementations via isolated-vm, not new Function() | SATISFIED | `executeSandboxedTool()` uses `ivm.Isolate`; grep returns zero new Function() matches in nodes-ai/src |
| SEC-02 | 01-01 | All execution IDs and workflow IDs use crypto.randomUUID() | SATISFIED | uuid.ts uses `randomUUID` from node:crypto exclusively |
| SEC-03 | 01-03 | EnvSecretsAdapter scopes secrets by tenant ID prefix | SATISFIED | Strict prefix-only lookup in env.ts; `sanitizeTenantId()` prevents injection |
| SEC-04 | 01-03 | HttpRequestNode validates URLs against SSRF protection utilities | SATISFIED | `validateURL()` called before every request in HttpRequestNode.ts |
| SEC-05 | 01-01 | Hardcoded NEXT_PUBLIC_APP_URL removed | SATISFIED | Zero matches for NEXT_PUBLIC_APP_URL or nextjs-engine.vercel.app in packages/src |
| REL-01 | 01-02 | DAG parallel execution uses immutable snapshot pattern | SATISFIED | `structuredClone(execution)` per branch at ExecutionOrchestrator.ts:943 |
| REL-02 | 01-02 | resumeFromCheckpoint correctly handles completed_with_errors | SATISFIED | Conditional status logic at WorkflowEngine.ts:625-639 |
| REL-03 | 01-02 | ParallelNode is a real implementation with proper synchronization | SATISFIED | Full implementation replacing stub; `mergeBranchResults()`, `validate()`, `metadata.parallel=true` signal |
| OBS-01 | 01-05 | ObservabilityManager wired into ExecutionOrchestrator via beforeNode/afterNode hooks | SATISFIED | factory.ts hooks call `recordNodeStart`/`recordNodeComplete`; security events emitted via `tenantContext.observability` |
| OBS-03 | 01-05 | ESLint v10 configured with typescript-eslint, eslint-plugin-security, no-eval, no-new-func rules | SATISFIED | `eslint.config.mjs` with all required rules at error level; turbo.json build depends on lint |
| SCH-01 | 01-04 | V1 workflow schema removed entirely | SATISFIED | WorkflowDefinitionV1 absent from workflow-schema.ts |
| SCH-02 | 01-04 | Migration utility converts V1 workflows to V2 with clear error messages | SATISFIED | `v1-migration.ts` with `V1MigrationError` (humanReadable diff + RFC 6902 jsonPatch + migrationGuide) |
| SCH-03 | 01-04 | any types replaced with proper generics in public API | SATISFIED | `TenantContext.metadata.properties` is `Record<string, unknown>`; `getStorageStats()` returns `StorageStats | { error: string }`, `getExecutionAuditTrail()` returns `AuditEntry[]` (concrete types in persistence.ts) |
| SCH-04 | 01-04 | ioredis and sqlite3 declared as peerDependencies with optional: true | SATISFIED | nodes-core/package.json: ioredis in peerDependencies with peerDependenciesMeta optional:true; ioredis absent from engine/package.json dependencies |
| SCH-05 | 01-04 | Persistence implementations lazy-loaded from engine | SATISFIED | StorageManager dynamic imports Redis/SQLite stores — static imports removed per comments at lines 12-13 |

All 15 Phase 1 requirements are SATISFIED. No orphaned requirements detected — every requirement mapped to Phase 1 in REQUIREMENTS.md traceability table is covered by a plan.

---

### Anti-Patterns Found

No blocking anti-patterns detected.

| File | Pattern | Severity | Notes |
|------|---------|----------|-------|
| `packages/engine/src/utils/security.ts` | `RateLimiter` class uses `any` for convexClient/api params | INFO | Pre-existing; eslint-disable comments document why (Convex type unavailable without convex dep). Not introduced in this phase. |
| `eslint.config.mjs` | Pre-existing `no-empty`, `prefer-const` rules set to `warn` not `error` | INFO | Intentional — phase 05 summary documents this decision to avoid blocking builds on pre-existing noise |

---

### Human Verification Required

None. All observability goals are verifiable via code inspection:
- ESLint rules are statically confirmed in eslint.config.mjs and turbo.json
- Sandbox isolation is confirmed via ivm.Isolate usage and absence of new Function()
- SSRF blocking is confirmed via validateURL() wiring
- Secret isolation is confirmed via structural code inspection of env.ts

---

## Gaps Summary

No gaps. All 17 must-have truths are verified, all 13 required artifacts are substantive and wired, all 8 key links are confirmed, and all 15 Phase 1 requirements have implementation evidence.

---

_Verified: 2026-02-21_
_Verifier: Claude (gsd-verifier)_

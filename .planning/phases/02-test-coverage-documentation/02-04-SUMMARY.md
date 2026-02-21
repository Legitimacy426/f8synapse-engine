---
phase: 02-test-coverage-documentation
plan: 04
subsystem: testing
tags: [vitest, tdd, workflow-validation, circular-dependencies, dfs, ssrf, security, dx]

# Dependency graph
requires:
  - phase: 01-security-hardening-reliability
    provides: isPrivateIP and isMetadataEndpoint in utils/security.ts (used by validateSecurityConstraints)

provides:
  - WorkflowValidator.validateCircularDependencies() — DFS cycle detection via next/onError edges and {{nodeId.field}} variable refs
  - WorkflowValidator.validateVariableFlow() — detects {{nodeId.field}} references to non-existent nodes
  - WorkflowValidator.validateSecurityConstraints() — blocks private IP and metadata endpoint URLs in node configs
  - validateWorkflow() surfaces circular dependency errors as 'Circular dependency detected: A -> B -> A'
  - StorageManager actionable error messages for missing ioredis and sqlite3 packages (DX-03)

affects:
  - 02-05
  - 02-06
  - Any phase that extends WorkflowValidator or adds new node types

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "TDD red-green-refactor: write failing tests first, implement minimal green, then refactor"
    - "DFS graph coloring (WHITE/GRAY/BLACK) for cycle detection in directed graphs"
    - "Recursive config traversal with extractConfigStrings() for deep value scanning"
    - "Shared helper extraction after GREEN phase (REFACTOR) — extractConfigStrings + extractVariableRefs"

key-files:
  created:
    - packages/engine/src/__tests__/WorkflowValidator.test.ts
  modified:
    - packages/engine/src/engine/WorkflowValidator.ts
    - packages/engine/src/persistence/StorageManager.ts

key-decisions:
  - "validateCircularDependencies builds adjacency list from both structural edges (next, onError) and data-flow edges ({{nodeId.field}} variable references)"
  - "Shared recursive config traversal extracted into extractConfigStrings() and extractVariableRefs() helper methods (REFACTOR step)"
  - "validateWorkflow() wires circular dependency detection — cycles become errors not warnings"
  - "DX-03: StorageManager errors include exact pnpm install command and createWorkflowEngine() config snippet — no reference to non-existent adapter packages"

patterns-established:
  - "Config scanning pattern: extractConfigStrings() recursively walks any object/array/string to collect all string leaf values"
  - "Variable ref pattern: /\\{\\{(\\w+)\\.\\w+\\}\\}/g extracts nodeId from template references across all config values"

requirements-completed:
  - DX-02
  - DX-03

# Metrics
duration: 8min
completed: 2026-02-21
---

# Phase 02 Plan 04: WorkflowValidator TDD + DX-03 Error Messages Summary

**DFS cycle detection (structural + variable-flow edges), variable reference validation, and security constraint scanning added to WorkflowValidator via TDD; StorageManager optional dependency errors rewritten to be immediately actionable**

## Performance

- **Duration:** ~8 min
- **Started:** 2026-02-21T03:53:38Z
- **Completed:** 2026-02-21T03:56:50Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments

- Replaced all three WorkflowValidator stubs with real implementations — DFS graph traversal for cycle detection, recursive config scanning for variable references and URL security checks
- 14 new TDD tests prove correctness: 6 for circular dependencies, 3 for variable flow, 3 for security constraints, 2 integration tests for validateWorkflow()
- StorageManager error messages for redis and sqlite now tell the developer exactly what to install (`pnpm add ioredis` / `pnpm add sqlite3`) and what config to pass to `createWorkflowEngine()` after installation

## Task Commits

Each task was committed atomically:

1. **RED — WorkflowValidator failing tests** - `5a370d0` (test)
2. **GREEN — WorkflowValidator implementation** - `4139a43` (feat)
3. **Task 2: StorageManager DX-03 error messages** - `227554f` (feat)

_Note: TDD task split into RED commit (test) + GREEN commit (feat). No REFACTOR commit needed — shared helpers were extracted inline during GREEN._

## Files Created/Modified

- `packages/engine/src/__tests__/WorkflowValidator.test.ts` - 14 TDD tests covering all three new validator methods plus validateWorkflow() integration
- `packages/engine/src/engine/WorkflowValidator.ts` - Real implementations replacing stubs: validateCircularDependencies() (DFS), validateVariableFlow() (config traversal), validateSecurityConstraints() (URL scanning), shared helper methods extractConfigStrings() and extractVariableRefs()
- `packages/engine/src/persistence/StorageManager.ts` - Improved redis and sqlite error messages with exact install commands and config snippets

## Decisions Made

- **Adjacency list edge types:** validateCircularDependencies() builds edges from both structural (next/onError) and data-flow ({{nodeId.field}}) sources — this means a variable reference cycle triggers the same detection as a structural cycle. Chosen because data dependencies are real execution-order dependencies.
- **Cycle path extraction:** DFS stack is maintained as an array; when a GRAY node is encountered, the cycle is sliced from the first occurrence in the stack through the back edge target. This gives human-readable `A -> B -> A` output.
- **validateWorkflow() wiring:** Only `validateCircularDependencies()` is automatically called inside `validateWorkflow()`. `validateVariableFlow()` and `validateSecurityConstraints()` remain callable independently — allows callers to opt into stricter checks without always paying the cost.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed incorrect NodeRegistry.register() call in test's makeRegistry() helper**
- **Found during:** Task 1 GREEN phase (Test 14 failing)
- **Issue:** `makeRegistry()` called `registry.register('http', {...})` but NodeRegistry.register() takes a single INodeImplementation argument (not two args). The string `'http'` was passed as the implementation object, causing the registry to have no valid types. Tests 1-12 passed because they called validator methods that bypass `validateNodes()`. Test 14 called `validateWorkflow()` which calls `validateNodes()`, which then added "unknown type: http" errors making `valid=false`.
- **Fix:** Changed `registry.register('http', {...})` to `registry.register({type: 'http', ...})` to match the actual API
- **Files modified:** packages/engine/src/__tests__/WorkflowValidator.test.ts
- **Verification:** All 14 tests pass including Test 14
- **Committed in:** `4139a43` (GREEN phase feat commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - bug in test helper)
**Impact on plan:** Necessary for Test 14 correctness. No scope creep.

## Issues Encountered

None beyond the auto-fixed test helper bug above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- WorkflowValidator is now production-ready for pre-execution validation: detects cycles, catches dangling variable references, and blocks SSRF-risk URLs in configs
- StorageManager provides clear DX for developers who hit missing optional dependencies
- Ready for 02-05 and 02-06 which can use these validators in integration tests or build on top of them

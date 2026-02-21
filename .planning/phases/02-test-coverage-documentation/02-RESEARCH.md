# Phase 02: Test Coverage + Documentation - Research

**Researched:** 2026-02-21
**Domain:** Vitest v4 testing, coverage thresholds, WorkflowValidator graph algorithms, documentation site selection, optional dependency error UX
**Confidence:** HIGH (core stack verified against official docs and codebase), MEDIUM (doc site recommendation), LOW (Vitest v4 exact package version in npm)

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| OBS-04 | Test coverage exceeds 30% for engine package with Vitest v4 | Coverage threshold syntax verified; current baseline is 12.22% stmt — gap is large but closable by testing StorageManager, WorkflowEngine, WorkflowValidator, and persistence stores |
| OBS-05 | Coverage thresholds enforced in CI — builds fail below threshold | `coverage.thresholds` in vitest.config.ts causes `vitest run --coverage` to exit non-zero when below threshold; CI already runs `pnpm turbo run test` |
| DOC-01 | Root README with what it is, install, 10-line example, architecture diagram | No existing README in repo root; must be created; 10-line example uses `createWorkflowEngine()` factory |
| DOC-02 | Getting Started guide — install, create engine, run first workflow (15 minutes) | Markdown file in docs/; covers `pnpm add @f8synapse/engine @f8synapse/nodes-core`, factory setup, MemoryExecutionStore |
| DOC-03 | Node Reference docs for all node types with config schema and example workflow JSON | 17 core nodes + 5 AI nodes; schema lives in each node's `Config` interface |
| DOC-04 | Multi-Tenant Setup guide — tenant isolation, per-tenant secrets, scoped engines | EnvSecretsAdapter uses `{TENANT_ID}_{KEY}` prefix pattern; each engine instance = one tenant |
| DOC-05 | AI Provider Configuration guide — OpenAI/Anthropic/Gemini setup with fallback examples | FallbackAwareProvider wraps ProviderRegistry; factory auto-registers all four providers |
| DOC-06 | 5-10 example workflows (hello world, HTTP integration, AI generation, conditional routing, multi-agent) | All node types exist in codebase; examples are JSON workflow definitions + runnable TypeScript harness |
| DX-02 | WorkflowValidator detects circular dependencies, validates variable flow, enforces security constraints | `validateCircularDependencies()` is a stub — needs DFS implementation; variable flow validation stub also exists |
| DX-03 | Proper error messages when optional adapter packages are missing | StorageManager already has pattern for Redis/SQLite (`Install it: pnpm add ioredis`); needs extension to adapter-redis package path |
</phase_requirements>

---

## Summary

Phase 2 spans three distinct technical domains: test infrastructure (OBS-04, OBS-05), validator completion (DX-02), and documentation (DOC-01 through DOC-06, DX-03). The testing work is the most mechanically complex — current statement coverage is 12.22% and must reach 30%+. The gap is not explained by missing test infrastructure (Vitest is already configured and 90 tests pass) but by zero coverage on large files: all of `persistence/`, all of `observability/`, and most of `engine/` except `CircuitBreaker`, `ErrorHandler`, `ExecutionOrchestrator`, and `VariableResolver`.

The Vitest v3 → v4 upgrade is a prerequisite for OBS-04. The breaking changes are narrow: `coverage.all` is removed (replace with explicit `coverage.include`), `poolOptions` is restructured (not used in this project), and `vi.restoreAllMocks` behavior changes (currently used in tests). The vitest.config.ts in the engine package requires only two additions: `coverage.include` and `coverage.thresholds`.

WorkflowValidator has well-scaffolded stub methods for circular dependency detection and variable flow validation — they need real implementations. Circular dependency detection uses standard DFS with a "gray set" (in-progress) / "black set" (done) coloring algorithm. The variable flow validation needs to extract `{{nodeId.field}}` references from node configs and build a dependency graph. Both can be implemented with pure TypeScript and no new dependencies.

Documentation can live as Markdown files in a `docs/` directory at the repo root. No documentation site framework is required for v1 — the requirement text calls for guides, not a deployed site. The examples (DOC-06) are runnable TypeScript files in an `examples/` directory.

**Primary recommendation:** Upgrade vitest to v4, add coverage.include + thresholds to vitest.config.ts, write tests targeting the uncovered high-value files (WorkflowEngine, StorageManager, WorkflowValidator, MemoryExecutionStore), implement DFS cycle detection in WorkflowValidator, and write Markdown docs. Everything builds on the existing stack — no new major dependencies needed.

---

## Standard Stack

### Core (already in project)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| vitest | ^4.x (upgrade from ^3.0.0) | Test runner | Same API as v3; v4 required by OBS-04 |
| @vitest/coverage-v8 | ^4.x (must match vitest) | Coverage via Node.js v8 | Zero config, works with native ESM |
| publint | ^0.3.17 (already installed) | Package.json lint for publish correctness | Catches workspace:* leaking into tarballs |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| @vitest/coverage-istanbul | alternative to v8 | Istanbul-based coverage | Only if v8 misses branches in dynamic imports; v8 is preferred |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| vitest v4 | Stay on v3 | OBS-04 explicitly requires v4; v3 is current — upgrade is necessary |
| Markdown docs in `docs/` | Docusaurus / Starlight / Nextra | Framework adds tooling overhead; requirement is "discoverable guides," not a deployed doc site; plain Markdown works for v1 |
| DFS in TypeScript | `graphlib` npm package | DFS is ~40 lines; no dependency needed for this simple use case |

**Installation (upgrade):**
```bash
pnpm add -D vitest@^4 @vitest/coverage-v8@^4 --filter @f8synapse/engine
```

---

## Architecture Patterns

### Recommended Project Structure

```
packages/engine/
├── src/
│   └── __tests__/
│       ├── CircuitBreaker.test.ts        # exists
│       ├── ErrorHandler.test.ts          # exists
│       ├── ExecutionOrchestrator.test.ts # exists
│       ├── VariableResolver.test.ts      # exists
│       ├── WorkflowEngine.test.ts        # NEW - plan 02-02
│       ├── WorkflowValidator.test.ts     # NEW - plan 02-04
│       ├── StorageManager.test.ts        # NEW - plan 02-02
│       ├── MemoryExecutionStore.test.ts  # NEW - plan 02-02
│       └── security/
│           ├── AgentNode.isolation.test.ts  # NEW - plan 02-01
│           ├── TenantSecrets.test.ts        # NEW - plan 02-01
│           └── DAGStress.test.ts            # NEW - plan 02-01
├── vitest.config.ts                      # needs coverage.include + thresholds
docs/
├── getting-started.md                    # NEW - plan 02-05
├── node-reference.md                     # NEW - plan 02-05
├── multi-tenant-setup.md                 # NEW - plan 02-05
├── ai-provider-configuration.md          # NEW - plan 02-05
└── examples/
    ├── 01-hello-world.ts                  # NEW - plan 02-06
    ├── 02-http-integration.ts             # NEW - plan 02-06
    ├── 03-ai-generation.ts                # NEW - plan 02-06
    ├── 04-conditional-routing.ts          # NEW - plan 02-06
    └── 05-multi-agent.ts                  # NEW - plan 02-06
README.md                                 # NEW - plan 02-05 (root)
examples/                                 # NEW - plan 02-06 (runnable)
```

### Pattern 1: Coverage Threshold Configuration (vitest.config.ts)

**What:** Add `coverage.include` and `coverage.thresholds` to enforce the 30% floor. In Vitest v4, `coverage.all` is removed — you must use `coverage.include` to report uncovered files.

**When to use:** Always with v4. Without `coverage.include`, only files imported during tests appear in the report, which inflates the percentage.

**Example:**
```typescript
// packages/engine/vitest.config.ts
// Source: https://vitest.dev/config/coverage + vitest.dev/guide/migration.html (v4)
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/index.ts',       // barrel files - no logic
        'src/types/**',          // type-only files - no runtime code
        'src/config/env.ts',     // env config — hard to test without env vars
      ],
      thresholds: {
        statements: 30,
        branches: 30,
        functions: 30,
        lines: 30,
      },
      reporter: ['text', 'json', 'html'],
    },
  },
})
```

### Pattern 2: DFS Circular Dependency Detection (WorkflowValidator)

**What:** Standard graph coloring DFS — WHITE (unvisited), GRAY (on recursion stack), BLACK (done). A GRAY node encountered during traversal = cycle found.

**When to use:** `validateCircularDependencies()` in WorkflowValidator — currently a stub that always returns `[]`.

**Example:**
```typescript
// Source: standard computer science DFS cycle detection
// Referenced: https://deepwiki.com/pahen/madge/4.4-circular-dependency-detection
validateCircularDependencies(workflow: WorkflowDefinition): string[][] {
  const cycles: string[][] = [];
  const color = new Map<string, 'WHITE' | 'GRAY' | 'BLACK'>();
  const path: string[] = [];

  for (const nodeId of Object.keys(workflow.nodes || {})) {
    color.set(nodeId, 'WHITE');
  }

  const dfs = (nodeId: string): void => {
    color.set(nodeId, 'GRAY');
    path.push(nodeId);

    const node = workflow.nodes[nodeId];
    const neighbors: string[] = [];
    if (node.next) neighbors.push(node.next);
    if (node.onError) neighbors.push(node.onError);

    for (const neighbor of neighbors) {
      if (!workflow.nodes[neighbor]) continue; // dangling ref — caught by validateNodeReferences
      if (color.get(neighbor) === 'GRAY') {
        // Found cycle — extract the cycle path
        const cycleStart = path.indexOf(neighbor);
        cycles.push([...path.slice(cycleStart), neighbor]);
      } else if (color.get(neighbor) === 'WHITE') {
        dfs(neighbor);
      }
    }

    path.pop();
    color.set(nodeId, 'BLACK');
  };

  for (const nodeId of Object.keys(workflow.nodes || {})) {
    if (color.get(nodeId) === 'WHITE') {
      dfs(nodeId);
    }
  }

  return cycles;
}
```

Note: The variable flow dependency graph (DAG-style `{{nodeId.data}}` references) uses a similar DFS but traverses config template strings rather than `next`/`onError` edges. The executionAnalyzer.ts already builds this dependency graph for the orchestrator — WorkflowValidator can reuse that logic.

### Pattern 3: Security Regression Tests

**What:** Tests for SEC-01 through SEC-05 fixes from Phase 1. Must use real `isolated-vm` (not mocked) for isolation tests.

**When to use:** Plan 02-01. These are the most critical tests because they prove the Phase 1 security fixes hold under pressure.

**Example structure:**
```typescript
// AgentNode.isolation.test.ts
describe('AgentNode isolated-vm sandbox', () => {
  it('1 - cannot access process.env from sandbox', async () => {
    // Execute code that tries to read process.env.SECRET
    // Expect: result.success = false OR result.data contains no env values
  });

  it('2 - cannot require() Node.js modules from sandbox', async () => {
    // Execute code that tries to require('fs')
    // Expect: exception thrown or blocked
  });

  it('3 - cannot escape sandbox via __proto__ manipulation', async () => { ... });
});

// TenantSecrets.test.ts
describe('Tenant secret isolation', () => {
  it('1 - EnvSecretsAdapter prefixes by tenant ID', async () => {
    process.env['TENANT_A_MY_SECRET'] = 'value-a';
    const adapterA = new EnvSecretsAdapter({ tenantId: 'tenant-a' } as TenantContext);
    const adapterB = new EnvSecretsAdapter({ tenantId: 'tenant-b' } as TenantContext);
    expect(await adapterA.getSecret('MY_SECRET')).toBe('value-a');
    expect(await adapterB.getSecret('MY_SECRET')).toBeNull(); // tenant B cannot read tenant A's secrets
  });
});
```

### Pattern 4: WorkflowEngine Test Setup (via factory)

**What:** WorkflowEngine constructor takes dependencies directly — no factory needed in tests. Use `MemoryExecutionStore` directly for storage.

**Example:**
```typescript
// Source: existing ExecutionOrchestrator.test.ts pattern + factory.ts
import { createWorkflowEngine } from '../engine/factory';

function createTestEngine(): WorkflowEngine {
  return createWorkflowEngine(
    { tenantId: 'test-tenant' },
    {
      store: new MemoryExecutionStore({ provider: 'memory' }),
      nodeRegistry: buildTestRegistry(), // register mock nodes
    }
  );
}
```

### Pattern 5: Optional Package Error Messages (DX-03)

**What:** When a consumer uses `storage: { provider: 'redis' }` without installing `ioredis`, StorageManager.createStore() already catches the dynamic import failure and re-throws with an install hint. The error message must reference `@f8synapse/adapter-redis` if that package is planned, not `ioredis` directly.

**Current state (StorageManager.ts):**
```typescript
throw new Error(
  'Redis storage requires the "ioredis" package.\n' +
  'Install it: pnpm add ioredis\n' + ...
);
```

**Required state (DX-03):**
- If `@f8synapse/adapter-redis` is the intended distribution channel, the error should say:
  `'Install @f8synapse/adapter-redis, then pass it via config.store'`
- This is a one-line change per optional dependency (redis, sqlite)
- Decision required: does the user install `ioredis` directly or install `@f8synapse/adapter-redis`? No CONTEXT.md exists — research recommends the adapter package pattern (consistent with `adapter-memory`, `adapter-convex`).

### Anti-Patterns to Avoid

- **Mocking the class under test:** `vi.mock('../engine/WorkflowEngine')` when testing WorkflowEngine is circular. Test behavior by calling real methods with mocked dependencies.
- **Coverage theater:** Including type-only files (`src/types/**`) in coverage include. These have no runtime statements so they inflate "covered" line counts without testing anything. Exclude them.
- **`coverage.all: true` in v4:** This option is removed in Vitest v4. Using it causes a config error. Use `coverage.include` instead.
- **Setting threshold to 30% globally without `coverage.include`:** Without `coverage.include`, only files imported during tests appear in the report. This makes 30% achievable without actually covering the important files — it just measures the already-tested files.
- **Circular dependency detection via `next` edges only:** The workflow DAG also has dependency edges from `{{nodeId.data}}` variable references in config. A complete circular dependency check must consider both edge types.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Coverage threshold enforcement | Custom exit-code script | `vitest run --coverage` with `coverage.thresholds` in config | Built into Vitest; exits non-zero automatically when below threshold |
| Cycle detection data structure | Custom graph class | Plain `Map<string, 'WHITE'\|'GRAY'\|'BLACK'>` + recursion | 40 lines of TypeScript; no dependency needed |
| Documentation site framework | Docusaurus, Nextra, Starlight | Markdown files in `docs/` | v1 requirement is guides, not a deployed site; frameworks add build step, maintenance, and versioning complexity |
| publint execution | Custom tarball inspection | `pnpm publint` (already in `pubcheck` script) | Already runs in CI via `pnpm turbo run pubcheck` |
| Test factories | `@faker-js/faker` or `factory-girl` | Inline factory functions (existing pattern) | Codebase uses `createMockNode()`, `createWorkflow()`, `createExecution()` pattern — keep consistent |

**Key insight:** The existing test infrastructure is sound. The 90 passing tests prove the pattern works. Coverage gap is a quantity problem (not enough test files), not a tooling problem.

---

## Common Pitfalls

### Pitfall 1: Vitest v4 `coverage.all` Removed

**What goes wrong:** Upgrading `vitest` and `@vitest/coverage-v8` to v4 without updating `vitest.config.ts`. If the old config has `coverage: { all: true }`, Vitest v4 throws a config validation error.

**Why it happens:** `coverage.all` is a removed option in v4. The v4 behavior change is: by default only files touched during test runs appear in coverage reports. To restore "report all source files" behavior, you must add `coverage.include`.

**How to avoid:** Remove `coverage.all` (not currently set in engine's vitest.config.ts — this is pre-emptive). Add `coverage.include: ['src/**/*.ts']` with appropriate exclusions.

**Warning signs:** `Error: Unknown configuration option "coverage.all"` in vitest output after upgrade.

### Pitfall 2: Threshold Passes Because Untested Files Are Excluded from Report

**What goes wrong:** After adding `coverage.thresholds`, the build passes at 85% coverage — but only because the 12 untested files aren't in the report at all.

**Why it happens:** Without `coverage.include`, Vitest v4 only reports files that are actually imported during the test run. The 4 existing test files only import ~15% of the codebase. The other 85% of files never appear in the report, so the percentage is calculated over the subset.

**How to avoid:** Always set `coverage.include: ['src/**/*.ts']` alongside thresholds. This forces all source files into the denominator.

**Warning signs:** Coverage report shows only 15-20 files instead of 40+.

### Pitfall 3: WorkflowEngine Tests Need Async StorageManager Setup

**What goes wrong:** Tests call `engine.executeWorkflow(...)` and get `Error: StorageManager requires initialization`. StorageManager.getStore() is async; the test doesn't await the setup.

**Why it happens:** `StorageManager.createStore()` is `async` (documented in Phase 1 decisions). The store is lazy-initialized on first `getStore()` call. Tests that use `executeWorkflow()` trigger this path.

**How to avoid:** Use `createWorkflowEngine()` factory with `store: new MemoryExecutionStore(...)` passed directly — this uses `StorageManager.fromStore()` which wraps an already-constructed store. No async setup needed in beforeEach.

**Warning signs:** `Error: Cannot call getStore before initialize()` in WorkflowEngine tests.

### Pitfall 4: Circular Dependency Detection Must Include Variable Reference Edges

**What goes wrong:** DFS traversal only follows `next` and `onError` edges. A workflow where `nodeA.config` references `{{nodeA.data}}` (self-reference) passes validation but causes infinite resolution at runtime.

**Why it happens:** The node graph has two kinds of edges: structural (`next`/`onError`) and data-flow (`{{nodeId.field}}` in config strings). Both create dependencies.

**How to avoid:** In `validateCircularDependencies()`, extract `{{...}}` template references from each node's config object (recursively) and add those edges to the adjacency list before running DFS.

**Warning signs:** Test case `nodeA references {{nodeA.data}}` passes validation when it should not.

### Pitfall 5: DX-03 Error Message References Wrong Package Name

**What goes wrong:** The error says `Install it: pnpm add ioredis` but the intended API is `@f8synapse/adapter-redis`. Developer installs `ioredis` directly, which still doesn't work because the adapter package wires things together differently.

**Why it happens:** StorageManager was written before the adapter package pattern was fully established.

**How to avoid:** Decision is needed (no CONTEXT.md): if `@f8synapse/adapter-redis` is the user-facing package, update error messages to reference it. If raw `ioredis` is still the path, keep existing messages.

**Recommendation:** Reference the adapter package name if the goal is to standardize the distribution. This aligns with `adapter-memory` and `adapter-convex` patterns already in the monorepo.

### Pitfall 6: `vi.restoreAllMocks` Behavior Change in Vitest v4

**What goes wrong:** Existing tests that rely on `vi.restoreAllMocks()` in `afterEach` to reset `vi.fn()` mocks will no longer have those mocks reset. In v4, `restoreAllMocks` only restores `vi.spyOn()` mocks.

**Why it happens:** Vitest v4 changed this intentionally. `vi.fn()` mocks must be reset via `vi.clearAllMocks()` or `vi.resetAllMocks()` instead.

**How to avoid:** Audit existing tests for `vi.restoreAllMocks()` usage. Add `vi.clearAllMocks()` to `afterEach` in any test that uses `vi.fn()` and relies on mock state being cleared between tests. The CircuitBreaker tests use `vi.useFakeTimers()` / `vi.useRealTimers()` — check if any use `vi.restoreAllMocks()`.

**Warning signs:** Tests that passed in v3 start leaking mock state in v4 — a mock that should return one value returns a stale value from a previous test.

---

## Code Examples

Verified patterns from official sources and codebase analysis:

### Coverage Configuration (Vitest v4, with threshold that fails CI)
```typescript
// packages/engine/vitest.config.ts
// Source: https://vitest.dev/config/coverage (verified Feb 2026)
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // v4 REQUIRED: coverage.all removed; must use include to report uncovered files
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/index.ts',
        'src/types/**',
      ],
      // Failing thresholds cause `vitest run --coverage` to exit non-zero
      thresholds: {
        statements: 30,
        branches: 30,
        functions: 30,
        lines: 30,
      },
      reporter: ['text', 'json', 'html'],
    },
  },
})
```

### CI Integration (existing ci.yml already works — just add --coverage flag)
```yaml
# .github/workflows/ci.yml addition
# The turbo "test" task runs "vitest run"
# To enforce coverage in CI, add a separate coverage step OR update the package script:
# "test": "vitest run --coverage"
# When thresholds are set, vitest exits non-zero if coverage drops below — CI fails automatically.
```

### WorkflowEngine Test (with MemoryExecutionStore)
```typescript
// Source: packages/engine/src/__tests__/WorkflowEngine.test.ts (to be created)
import { describe, it, expect, beforeEach } from 'vitest';
import { createWorkflowEngine } from '../engine/factory';
import { MemoryExecutionStore } from '../persistence/MemoryExecutionStore';
import { NodeRegistry } from '../engine/NodeRegistry';

describe('WorkflowEngine', () => {
  let engine: WorkflowEngine;

  beforeEach(() => {
    const registry = new NodeRegistry();
    registry.register({
      type: 'test',
      execute: async () => ({ success: true, data: 'ok' }),
    });
    engine = createWorkflowEngine(
      { tenantId: 'test-tenant' },
      {
        store: new MemoryExecutionStore({ provider: 'memory' }),
        nodeRegistry: registry,
      }
    );
  });

  it('1 - executes workflow and returns completed status', async () => {
    const result = await engine.executeWorkflow({
      name: 'test',
      version: '2.0',
      startNode: 'start',
      nodes: { start: { id: 'start', type: 'test', config: {} } },
    });
    expect(result.status).toBe('completed');
  });
});
```

### WorkflowValidator Circular Dependency Test (DX-02)
```typescript
// Source: to be created in packages/engine/src/__tests__/WorkflowValidator.test.ts
describe('WorkflowValidator.validateCircularDependencies', () => {
  it('1 - returns empty array for a linear workflow', () => {
    const cycles = validator.validateCircularDependencies(linearWorkflow);
    expect(cycles).toHaveLength(0);
  });

  it('2 - detects simple A -> B -> A cycle', () => {
    const workflow = {
      name: 'cyclic', version: '2.0', startNode: 'A',
      nodes: {
        A: { id: 'A', type: 'test', config: {}, next: 'B' },
        B: { id: 'B', type: 'test', config: {}, next: 'A' }, // cycle
      },
    };
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles.length).toBeGreaterThan(0);
    expect(cycles[0]).toContain('A');
    expect(cycles[0]).toContain('B');
  });

  it('3 - returns structured ValidationResult with cycle description in errors', () => {
    // validateWorkflow() should call validateCircularDependencies() and surface cycles as errors
    const result = validator.validateWorkflow(cyclicWorkflow);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('circular'))).toBe(true);
  });
});
```

### Optional Dependency Error Message Pattern (DX-03)
```typescript
// Current (StorageManager.ts) — already implemented for Redis/SQLite:
case 'redis': {
  try {
    const { RedisExecutionStore } = await import('./RedisExecutionStore');
    return new RedisExecutionStore(this.tenantId, tenantConfig);
  } catch {
    throw new Error(
      'Redis storage requires @f8synapse/adapter-redis.\n' +
      'Install it: pnpm add @f8synapse/adapter-redis\n' +
      'Then pass it via config.store in createWorkflowEngine()'
    );
  }
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `coverage.all: true` | `coverage.include: ['src/**/*.ts']` | Vitest v4 (Dec 2025) | Must update vitest.config.ts on upgrade; old config throws |
| `poolOptions.threads` | `maxWorkers` at top level | Vitest v4 | Not used in this project; no action needed |
| `vi.restoreAllMocks()` resets vi.fn() | Only restores vi.spyOn() | Vitest v4 | Audit tests that rely on vi.fn() state being cleared |
| `@vitest/browser/context` imports | `vitest/browser` imports | Vitest v4 | Not used in this project (no browser tests) |
| `reporterOptions.basic` | Use `default` reporter + `summary: false` | Vitest v4 | Not used in this project |

**Deprecated/outdated:**
- `coverage.all`: removed in v4 — replace with `coverage.include`
- `coverage.ignoreEmptyLines`: removed in v4 — lines without runtime code are automatically excluded
- `workspace` field in vitest config: renamed to `projects` in v4 — not used in this project

---

## Current Coverage Baseline (verified by running tests)

```
All files | 12.22% stmts | 75.52% branch | 66.48% funcs | 12.22% lines
```

**Uncovered high-value files (0% statements, ordered by lines of code):**
- `engine/WorkflowEngine.ts` (~400 LOC) — executeWorkflow, checkpoint, resume
- `persistence/StorageManager.ts` (~200 LOC) — createStore, lazy-load, injectedStore paths
- `persistence/MemoryExecutionStore.ts` (~370 LOC) — save, load, update, list, checkpoint
- `engine/WorkflowValidator.ts` (~260 LOC) — validateWorkflow, detectOrphanedNodes
- `observability/ObservabilityManager.ts` (~820 LOC) — recordNodeStart/complete
- `persistence/FileExecutionStore.ts` (~390 LOC)
- `utils/security.ts` (~340 LOC) — validateURL, SSRF, sanitizeInput, RateLimiter

**Already covered (keep):**
- `CircuitBreaker.ts` — 100% branches
- `ErrorHandler.ts` — high coverage
- `ExecutionOrchestrator.ts` — good coverage
- `VariableResolver.ts` — 72% stmts

**Coverage math for 30% target:**
- Current: 90 tests cover ~15 of ~55 source files
- Need: ~30% of all statement lines covered
- Strategy: WorkflowEngine + MemoryExecutionStore + StorageManager + WorkflowValidator combined are the largest uncovered files. Testing these four thoroughly should push statements from 12% to 30%+.
- Security regression tests (plan 02-01) add ~10-15 tests but cover AgentNode, EnvSecretsAdapter, and security utilities — pushing coverage further.

---

## Open Questions

1. **DX-03: Adapter package vs raw peer dependency**
   - What we know: StorageManager error messages currently say `pnpm add ioredis`. The monorepo has `adapter-memory` and `adapter-convex` packages suggesting an adapter package pattern.
   - What's unclear: Is `@f8synapse/adapter-redis` a planned package in Phase 2, or is direct `ioredis` install still the path?
   - Recommendation: Default to updating error messages to reference the adapter package pattern (`@f8synapse/adapter-redis`) for consistency. If that package doesn't exist yet in Phase 2, message should say `pnpm add ioredis` and note Redis support is built-in.

2. **Documentation location: `docs/` vs `packages/docs/`**
   - What we know: No documentation exists. DOC-02 says "15 minute getting started" — implies developer-facing Markdown.
   - What's unclear: Should docs be a workspace package (to enable future Docusaurus build) or just a `docs/` folder at the root?
   - Recommendation: Plain `docs/` at root for Phase 2. No framework needed. Upgrade to Starlight or Docusaurus in a future phase if desired.

3. **Example workflow format: JSON files vs TypeScript runnable scripts**
   - What we know: DOC-06 says "5-10 example workflows." DOC-02 implies runnable first-workflow experience.
   - What's unclear: Should examples be `.json` workflow definitions only, or `.ts` files that instantiate the engine and run the workflow?
   - Recommendation: Both. Each example is a `.ts` file that defines the workflow JSON inline and runs it, so a developer can do `npx ts-node examples/01-hello-world.ts` and see output.

4. **Coverage target: 30% globally or 30% for specific files?**
   - What we know: OBS-04 says "30%+" for the engine package. The current vitest config covers only the `@f8synapse/engine` package.
   - What's unclear: Does "engine package" mean only `packages/engine/` or the broader engine surface including `nodes-core`?
   - Recommendation: Interpret as `packages/engine/` only — this is the package with the `vitest.config.ts` and the `test:coverage` script. Nodes packages don't have their own vitest configs yet.

---

## Sources

### Primary (HIGH confidence)

- `packages/engine/vitest.config.ts` — current Vitest configuration; confirmed v3 syntax
- `packages/engine/package.json` — vitest@^3.0.0, @vitest/coverage-v8@^3.0.0 confirmed
- `packages/engine/src/__tests__/*.test.ts` — existing test patterns; 90 tests, 12.22% coverage confirmed by running `vitest run --coverage`
- `packages/engine/src/engine/WorkflowValidator.ts` — stub methods confirmed; DFS implementation needed
- `packages/engine/src/persistence/StorageManager.ts` — optional dep error pattern confirmed
- `.github/workflows/ci.yml` — existing CI runs `pnpm turbo run test` (no coverage step)
- [https://vitest.dev/guide/migration.html](https://vitest.dev/guide/migration.html) — v3→v4 breaking changes: `coverage.all` removed, `vi.restoreAllMocks` behavior
- [https://vitest.dev/config/coverage](https://vitest.dev/config/coverage) — `coverage.thresholds` syntax confirmed

### Secondary (MEDIUM confidence)

- [https://vitest.dev/blog/vitest-4](https://vitest.dev/blog/vitest-4) — v4 release notes; confirms browser mode stable, `coverage.all` removal mentioned
- [https://github.com/vitest-dev/vitest/releases/tag/v4.0.0](https://github.com/vitest-dev/vitest/releases/tag/v4.0.0) — release changelog reference
- [https://deepwiki.com/pahen/madge/4.4-circular-dependency-detection](https://deepwiki.com/pahen/madge/4.4-circular-dependency-detection) — DFS gray/black coloring algorithm for cycle detection
- [https://blog.logrocket.com/starlight-vs-docusaurus-building-documentation/](https://blog.logrocket.com/starlight-vs-docusaurus-building-documentation/) — doc site comparison

### Tertiary (LOW confidence — use with caution)

- Vitest v4 exact npm version number: research found v4 is released (Dec 2025 per InfoQ article) but `^4` version specifier assumes npm has stable v4.x — verify before publishing plan.

---

## Metadata

**Confidence breakdown:**
- Standard stack (Vitest v4 upgrade path): HIGH — confirmed via official migration guide
- Coverage threshold configuration syntax: HIGH — confirmed via official config docs
- DFS cycle detection algorithm: HIGH — standard CS algorithm, confirmed via multiple sources
- Vitest v4 breaking changes (coverage.all, vi.restoreAllMocks): HIGH — confirmed via official migration guide
- Documentation site recommendation (Markdown files): MEDIUM — pragmatic choice for v1, not verified against user preferences
- DX-03 adapter package naming: LOW — depends on unresolved architectural decision (no CONTEXT.md)

**Research date:** 2026-02-21
**Valid until:** 2026-03-23 (stable libraries, 30-day window); Vitest v4 API is stable

# Testing Patterns

**Analysis Date:** 2026-02-21

## Test Framework

**Runner:**
- Vitest 3.0.0
- Configuration: `vitest.config.ts` in packages with tests (e.g., `packages/engine/vitest.config.ts`)
- Environment: Node.js (not browser/jsdom)

**Assertion Library:**
- Vitest built-in `expect()` API (compatible with Jest syntax)
- No separate assertion library required

**Run Commands:**
```bash
# Run all tests
pnpm test                    # Runs via turbo, executes per-package test scripts

# Watch mode
pnpm run test:watch         # Individual package test:watch script

# Coverage
pnpm run test:coverage      # Individual package test:coverage script (requires @vitest/coverage-v8)
```

**Per-Package Test Scripts (engine package example):**
```json
{
  "test": "vitest run",
  "test:watch": "vitest",
  "test:coverage": "vitest run --coverage"
}
```

## Test File Organization

**Location:**
- Co-located with source code in `src/__tests__/` directories
- Alternative: Tests in same file with `.test.ts` suffix (no examples found in codebase, but supported)

**Naming:**
- Pattern: `ComponentName.test.ts`
- Examples: `CircuitBreaker.test.ts`, `ErrorHandler.test.ts`, `ExecutionOrchestrator.test.ts`

**Structure:**
```
packages/engine/src/
├── __tests__/
│   ├── CircuitBreaker.test.ts
│   ├── ErrorHandler.test.ts
│   ├── ExecutionOrchestrator.test.ts
│   └── VariableResolver.test.ts
├── engine/
│   ├── CircuitBreaker.ts          # Implementation
│   └── ErrorHandler.ts             # Implementation
└── types/
    └── resilience.ts
```

**Vitest Config Pattern:**
```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
```

## Test Structure

**Suite Organization:**
```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('ComponentName', () => {
  beforeEach(() => {
    // Setup before each test
  });

  afterEach(() => {
    // Cleanup after each test
  });

  describe('methodName', () => {
    it('1 - should do something specific', () => {
      // Arrange, Act, Assert
    });

    it('2 - should handle edge case', () => {
      // Test
    });
  });
});
```

**Patterns:**

1. **Arrange-Act-Assert (AAA):**
```typescript
it('executes a single node and stores result', async () => {
  // Arrange
  const mockNode = createMockNode({ success: true, data: { value: 42 } });
  registry.register(mockNode);
  const workflow = createWorkflow({ start: { id: 'start', type: 'test', config: {} } });
  const execution = createExecution();
  const orchestrator = new ExecutionOrchestrator(registry);

  // Act
  await orchestrator.executeNode(workflow, execution, 'start');

  // Assert
  expect(execution.results['start']).toBeDefined();
  expect(execution.results['start'].success).toBe(true);
});
```

2. **Numbered Test Descriptions:**
Tests use numbered descriptions (e.g., `it('1 - transitions from CLOSED to OPEN...')`) for easy reference and organization. This is seen throughout CircuitBreaker.test.ts and ErrorHandler.test.ts.

3. **Setup Helpers:**
```typescript
const makePolicy = (overrides?: Partial<CircuitBreakerPolicy>): CircuitBreakerPolicy => ({
  failureThreshold: 3,
  evaluationWindow: 60_000,
  recoveryTimeout: 10_000,
  minimumCalls: 0,
  ...overrides,
});

function createMockNode(result: NodeResult): INodeImplementation {
  return {
    type: 'test',
    execute: vi.fn().mockResolvedValue(result),
  };
}
```

4. **Logical Grouping with Section Comments:**
```typescript
// ─────────────────────────────────────────────────
// Tests for CLOSED -> OPEN transitions
// ─────────────────────────────────────────────────

it('1 - transitions from CLOSED to OPEN after failureThreshold failures', async () => {
  // ...
});
```

## Mocking

**Framework:** Vitest's `vi` object (compatible with Jest's `jest` object)

**Patterns:**

1. **Module Mocking:**
```typescript
vi.mock('../utils/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));
```

2. **Function Spying:**
```typescript
const spy = vi.spyOn(Math, 'random');
spy.mockReturnValue(0.5);
// ... test code ...
spy.mockRestore();
```

3. **Mock Resolution Values:**
```typescript
const mockNode = createMockNode({ success: true, data: { value: 42 } });
// Internally uses vi.fn().mockResolvedValue(result)
```

4. **Fake Timers:**
```typescript
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// Advance time in tests
vi.advanceTimersByTime(5000);
```

**What to Mock:**
- External dependencies (APIs, databases)
- Logger (to avoid cluttering test output)
- Modules with side effects
- Time-dependent functionality (timers, dates)

**What NOT to Mock:**
- The code you're testing
- Core utility functions used throughout
- Business logic that's essential to the behavior being tested

## Fixtures and Factories

**Test Data Factories:**
```typescript
const makePolicy = (overrides?: Partial<CircuitBreakerPolicy>): CircuitBreakerPolicy => ({
  failureThreshold: 3,
  evaluationWindow: 60_000,
  recoveryTimeout: 10_000,
  minimumCalls: 0,
  ...overrides,
});

function createMockNode(result: NodeResult): INodeImplementation {
  return {
    type: 'test',
    execute: vi.fn().mockResolvedValue(result),
  };
}

function createExecution(workflowId = 'wf-1'): WorkflowExecution {
  return {
    id: 'exec-1',
    workflowId,
    status: 'running',
    startedAt: Date.now(),
    results: {},
    variables: {},
  };
}

function createWorkflow(
  nodes: WorkflowDefinition['nodes'],
  startNode = 'start'
): WorkflowDefinition {
  return {
    name: 'test-workflow',
    version: '1.0.0',
    startNode,
    nodes,
  };
}
```

**Location:**
- Factories defined at top of test file, before `describe()` blocks
- Organized after imports but before test suites
- Reusable across multiple test cases

**Convention:**
- Factory naming: `create[Type]()` or `make[Type]()`
- Support optional overrides for customization
- Provide sensible defaults for required fields

## Coverage

**Requirements:** Not enforced in codebase (no coverage thresholds in vitest.config)

**View Coverage:**
```bash
pnpm run test:coverage    # Generates coverage report for individual package
```

**Coverage Configuration:**
- Uses `@vitest/coverage-v8` provider
- Configuration in package.json or vitest.config.ts
- Outputs coverage results (default format depends on v8 provider settings)

## Test Types

**Unit Tests:**
- Scope: Single functions or methods in isolation
- Approach: Mock dependencies, test behavior with various inputs
- Examples: `VariableResolver.test.ts` for path resolution, `ErrorHandler.test.ts` for error categorization
- Focus: Edge cases, boundary conditions, error handling

**Integration Tests:**
- Scope: Multiple components working together (e.g., CircuitBreaker + ErrorHandler)
- Approach: Light mocking, real object interactions
- Example: `ExecutionOrchestrator.test.ts` tests workflow orchestration with registry
- Use mocked nodes but real orchestration logic

**E2E Tests:**
- Framework: Not used in current codebase
- Would test: Full workflow execution end-to-end
- Would require: Real persistence layer, potentially real external APIs

## Common Patterns

**Async Testing:**
```typescript
it('should resolve with success', async () => {
  const result = await someAsyncFunction();
  expect(result).toBe('success');
});

it('should reject with error', async () => {
  await expect(someAsyncFunction()).rejects.toThrow('error message');
});

// With fake timers
it('should timeout after 1000ms', async () => {
  const promise = TimeoutHandler.executeWithTimeout(operation, 1000);
  vi.advanceTimersByTime(1001);
  await expect(promise).rejects.toThrow('Operation timed out after 1000ms');
});
```

**Error Testing:**
```typescript
it('should categorize HTTP 400 as PERMANENT', () => {
  expect(ErrorHandler.categorizeError(new Error('Bad request'), undefined, 400))
    .toBe(ErrorCategory.PERMANENT);
});

it('should categorize ECONNREFUSED as TRANSIENT', () => {
  expect(ErrorHandler.categorizeError(new Error('connect ECONNREFUSED 127.0.0.1:3000')))
    .toBe(ErrorCategory.TRANSIENT);
});
```

**State Machine Testing (CircuitBreaker):**
```typescript
it('transitions from CLOSED to OPEN after failureThreshold failures', async () => {
  const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 3 }));

  for (let i = 0; i < 3; i++) {
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
  }

  expect(breaker.getStats().state).toBe(CircuitState.OPEN);
});

it('transitions from OPEN to HALF_OPEN after recoveryTimeout elapses', async () => {
  const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1, recoveryTimeout: 5000 }));
  await expect(breaker.execute(fail)).rejects.toThrow('boom');

  vi.advanceTimersByTime(5000);

  const result = await breaker.execute(succeed);
  expect(result).toBe('ok');
  expect(breaker.getStats().state).toBe(CircuitState.CLOSED);
});
```

**Spy Usage (Math.random):**
```typescript
it('Jitter applies randomness', () => {
  const randomSpy = vi.spyOn(Math, 'random');

  randomSpy.mockReturnValue(0.5);
  const delayNoOffset = ErrorHandler.calculateRetryDelay(0, 1000, 2, 30000, 0.5);
  expect(delayNoOffset).toBe(1000);

  randomSpy.mockReturnValue(0.0);
  const delayNegJitter = ErrorHandler.calculateRetryDelay(0, 1000, 2, 30000, 0.5);
  expect(delayNegJitter).toBe(500);

  randomSpy.mockRestore();
});
```

**Mocking Timers with Setup/Teardown:**
```typescript
describe('TimeoutHandler.executeWithTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should complete before timeout', async () => {
    const operation = () => Promise.resolve('success');
    const result = await TimeoutHandler.executeWithTimeout(operation, 5000);
    expect(result).toBe('success');
  });

  it('should timeout when operation takes too long', async () => {
    const operation = () => new Promise<string>((resolve) => {
      setTimeout(() => resolve('too late'), 10000);
    });

    const promise = TimeoutHandler.executeWithTimeout(operation, 1000);
    vi.advanceTimersByTime(1001);

    await expect(promise).rejects.toThrow('Operation timed out after 1000ms');
  });
});
```

## Best Practices

1. **Use Numbered Descriptions:** Makes it easy to reference specific tests and shows test coverage at a glance

2. **Group Related Tests:** Use nested `describe()` blocks to organize test suites by functionality

3. **Helper Functions First:** Define factories and helpers before test suites for clarity

4. **Mock Logger in Setup:** Silence logger output with module mocking in all tests to avoid cluttering output

5. **Test Behavior, Not Implementation:** Focus on what the function does, not how it does it

6. **Use Realistic Data:** Factories should provide sensible defaults that reflect real usage

7. **Section Comments:** Use comment markers (`// ─────────`) to visually separate logical test groups

8. **Consistency:** All async tests use `async/await`, all state tests check before and after states

---

*Testing analysis: 2026-02-21*

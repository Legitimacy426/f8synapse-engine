import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CircuitBreaker, CircuitBreakerRegistry } from '../engine/CircuitBreaker';
import { CircuitBreakerPolicy, CircuitState } from '../types/resilience';

// Silence logger output during tests
vi.mock('../utils/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

const makePolicy = (overrides?: Partial<CircuitBreakerPolicy>): CircuitBreakerPolicy => ({
  failureThreshold: 3,
  evaluationWindow: 60_000,
  recoveryTimeout: 10_000,
  minimumCalls: 0,
  ...overrides,
});

const fail = () => Promise.reject(new Error('boom'));
const succeed = () => Promise.resolve('ok');

describe('CircuitBreaker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // 1. CLOSED -> OPEN after failureThreshold failures
  it('transitions from CLOSED to OPEN after failureThreshold failures', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 3 }));

    for (let i = 0; i < 3; i++) {
      await expect(breaker.execute(fail)).rejects.toThrow('boom');
    }

    expect(breaker.getStats().state).toBe(CircuitState.OPEN);
  });

  // 2. OPEN rejects immediately without calling the operation
  it('rejects immediately when OPEN without calling the operation', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1 }));
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);

    const spy = vi.fn(succeed);
    await expect(breaker.execute(spy)).rejects.toThrow(/Circuit breaker is OPEN/);
    expect(spy).not.toHaveBeenCalled();
  });

  // 3. OPEN -> HALF_OPEN after recoveryTimeout elapses
  it('transitions from OPEN to HALF_OPEN after recoveryTimeout elapses', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1, recoveryTimeout: 5000 }));
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);

    vi.advanceTimersByTime(5000);

    // The next execute call triggers updateState which moves to HALF_OPEN
    const result = await breaker.execute(succeed);
    expect(result).toBe('ok');
    // After success in HALF_OPEN it should be CLOSED
    expect(breaker.getStats().state).toBe(CircuitState.CLOSED);
  });

  // 4. HALF_OPEN + success -> CLOSED (failureCount resets)
  it('transitions from HALF_OPEN to CLOSED on success and resets failureCount', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1, recoveryTimeout: 5000 }));
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);

    vi.advanceTimersByTime(5000);

    await breaker.execute(succeed);
    const stats = breaker.getStats();
    expect(stats.state).toBe(CircuitState.CLOSED);
    expect(stats.failureCount).toBe(0);
  });

  // 5. HALF_OPEN + failure -> OPEN
  it('transitions from HALF_OPEN back to OPEN on failure', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1, recoveryTimeout: 5000 }));
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);

    vi.advanceTimersByTime(5000);

    // In HALF_OPEN, a failure should open it again
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);
  });

  // 6. minimumCalls guard prevents premature opening
  it('does not open circuit when total calls are below minimumCalls', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1, minimumCalls: 5 }));

    // One failure, but we need at least 5 total calls before evaluation
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.CLOSED);
    expect(breaker.getStats().failureCount).toBe(1);
  });

  // 7. reset() forces CLOSED state and resets all counters
  it('resets to CLOSED state and clears all counters', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 1 }));
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);

    breaker.reset();

    const stats = breaker.getStats();
    expect(stats.state).toBe(CircuitState.CLOSED);
    expect(stats.failureCount).toBe(0);
    expect(stats.successCount).toBe(0);
    expect(stats.lastFailureTime).toBeUndefined();
    expect(stats.lastSuccessTime).toBeUndefined();
    expect(stats.nextRetryTime).toBeUndefined();
  });

  // 8. getStats() returns correct state/counts
  it('returns accurate statistics via getStats()', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 5 }));

    await breaker.execute(succeed);
    await breaker.execute(succeed);
    await expect(breaker.execute(fail)).rejects.toThrow();

    const stats = breaker.getStats();
    expect(stats.state).toBe(CircuitState.CLOSED);
    expect(stats.successCount).toBe(2);
    expect(stats.failureCount).toBe(1);
    expect(stats.lastSuccessTime).toBeDefined();
    expect(stats.lastFailureTime).toBeDefined();
  });

  // 9. Successful operations in CLOSED don't change state
  it('stays CLOSED after successful operations', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy());

    await breaker.execute(succeed);
    await breaker.execute(succeed);
    await breaker.execute(succeed);

    const stats = breaker.getStats();
    expect(stats.state).toBe(CircuitState.CLOSED);
    expect(stats.successCount).toBe(3);
    expect(stats.failureCount).toBe(0);
  });

  // 10. Mixed successes and failures below threshold stay CLOSED
  it('stays CLOSED when failures are below threshold', async () => {
    const breaker = new CircuitBreaker('svc', makePolicy({ failureThreshold: 3 }));

    await breaker.execute(succeed);
    await expect(breaker.execute(fail)).rejects.toThrow();
    await breaker.execute(succeed);
    await expect(breaker.execute(fail)).rejects.toThrow();
    await breaker.execute(succeed);

    const stats = breaker.getStats();
    expect(stats.state).toBe(CircuitState.CLOSED);
    expect(stats.failureCount).toBe(2);
    expect(stats.successCount).toBe(3);
  });
});

describe('CircuitBreakerRegistry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // 11. Lazy creation: getBreaker creates on first call
  it('creates a new breaker on first getBreaker call', () => {
    const registry = new CircuitBreakerRegistry(makePolicy());
    const breaker = registry.getBreaker('new-svc');

    expect(breaker).toBeInstanceOf(CircuitBreaker);
    expect(breaker.getStats().state).toBe(CircuitState.CLOSED);
  });

  // 12. Same name returns same instance
  it('returns the same instance for the same service name', () => {
    const registry = new CircuitBreakerRegistry(makePolicy());
    const first = registry.getBreaker('svc-a');
    const second = registry.getBreaker('svc-a');

    expect(first).toBe(second);
  });

  // 13. getAllStats() returns stats for all breakers
  it('returns stats for all registered breakers', async () => {
    const registry = new CircuitBreakerRegistry(makePolicy());
    registry.getBreaker('svc-a');
    registry.getBreaker('svc-b');

    const allStats = registry.getAllStats();
    expect(allStats.size).toBe(2);
    expect(allStats.has('svc-a')).toBe(true);
    expect(allStats.has('svc-b')).toBe(true);
    expect(allStats.get('svc-a')!.state).toBe(CircuitState.CLOSED);
  });

  // 14. resetAll() resets all breakers
  it('resets all breakers to CLOSED state', async () => {
    const policy = makePolicy({ failureThreshold: 1 });
    const registry = new CircuitBreakerRegistry(policy);

    await expect(registry.execute('svc-a', fail)).rejects.toThrow();
    await expect(registry.execute('svc-b', fail)).rejects.toThrow();

    expect(registry.getBreaker('svc-a').getStats().state).toBe(CircuitState.OPEN);
    expect(registry.getBreaker('svc-b').getStats().state).toBe(CircuitState.OPEN);

    registry.resetAll();

    expect(registry.getBreaker('svc-a').getStats().state).toBe(CircuitState.CLOSED);
    expect(registry.getBreaker('svc-b').getStats().state).toBe(CircuitState.CLOSED);
  });

  // 15. removeBreaker() removes a specific breaker
  it('removes a specific breaker from the registry', () => {
    const registry = new CircuitBreakerRegistry(makePolicy());
    const original = registry.getBreaker('svc-x');
    registry.removeBreaker('svc-x');

    // Getting again should create a fresh instance
    const fresh = registry.getBreaker('svc-x');
    expect(fresh).not.toBe(original);
  });

  // 16. execute() delegates to the breaker
  it('delegates execution to the underlying breaker', async () => {
    const registry = new CircuitBreakerRegistry(makePolicy());
    const result = await registry.execute('svc', () => Promise.resolve(42));

    expect(result).toBe(42);
    expect(registry.getBreaker('svc').getStats().successCount).toBe(1);
  });

  // 17. Custom policy is used when provided
  it('uses a custom policy when provided to getBreaker', async () => {
    const registry = new CircuitBreakerRegistry(makePolicy({ failureThreshold: 10 }));
    const customPolicy = makePolicy({ failureThreshold: 1 });

    const breaker = registry.getBreaker('custom-svc', customPolicy);
    await expect(breaker.execute(fail)).rejects.toThrow();

    // With failureThreshold: 1, a single failure should open the circuit
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);
  });

  // 18. Default policy is used when no policy provided
  it('uses the default policy when no policy is provided', async () => {
    const defaultPolicy = makePolicy({ failureThreshold: 3 });
    const registry = new CircuitBreakerRegistry(defaultPolicy);

    const breaker = registry.getBreaker('default-svc');

    // Two failures should not open circuit with threshold of 3
    await expect(breaker.execute(fail)).rejects.toThrow();
    await expect(breaker.execute(fail)).rejects.toThrow();
    expect(breaker.getStats().state).toBe(CircuitState.CLOSED);

    // Third failure should open it
    await expect(breaker.execute(fail)).rejects.toThrow();
    expect(breaker.getStats().state).toBe(CircuitState.OPEN);
  });
});

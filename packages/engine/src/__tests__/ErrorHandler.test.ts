import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ErrorHandler, TimeoutHandler } from '../engine/ErrorHandler';
import { ErrorCategory } from '../types/resilience';

// ─── categorizeError ────────────────────────────────────────────────

describe('ErrorHandler.categorizeError', () => {
  it('1. HTTP 400 → PERMANENT', () => {
    expect(ErrorHandler.categorizeError(new Error('Bad request'), undefined, 400))
      .toBe(ErrorCategory.PERMANENT);
  });

  it('2. HTTP 401 → AUTH', () => {
    expect(ErrorHandler.categorizeError(new Error('Unauthorized'), undefined, 401))
      .toBe(ErrorCategory.AUTH);
  });

  it('3. HTTP 403 → AUTH', () => {
    expect(ErrorHandler.categorizeError(new Error('Forbidden'), undefined, 403))
      .toBe(ErrorCategory.AUTH);
  });

  it('4. HTTP 408 → TRANSIENT', () => {
    expect(ErrorHandler.categorizeError(new Error('Request Timeout'), undefined, 408))
      .toBe(ErrorCategory.TRANSIENT);
  });

  it('5. HTTP 429 → RESOURCE', () => {
    expect(ErrorHandler.categorizeError(new Error('Too Many Requests'), undefined, 429))
      .toBe(ErrorCategory.RESOURCE);
  });

  it('6. HTTP 500 → TRANSIENT', () => {
    expect(ErrorHandler.categorizeError(new Error('Internal Server Error'), undefined, 500))
      .toBe(ErrorCategory.TRANSIENT);
  });

  it('7. HTTP 502 → TRANSIENT', () => {
    expect(ErrorHandler.categorizeError(new Error('Bad Gateway'), undefined, 502))
      .toBe(ErrorCategory.TRANSIENT);
  });

  it('8. HTTP 503 → RESOURCE', () => {
    expect(ErrorHandler.categorizeError(new Error('Service Unavailable'), undefined, 503))
      .toBe(ErrorCategory.RESOURCE);
  });

  it('9. HTTP 504 → TRANSIENT', () => {
    expect(ErrorHandler.categorizeError(new Error('Gateway Timeout'), undefined, 504))
      .toBe(ErrorCategory.TRANSIENT);
  });

  it('10. Error message containing "ECONNREFUSED" → TRANSIENT', () => {
    expect(ErrorHandler.categorizeError(new Error('connect ECONNREFUSED 127.0.0.1:3000')))
      .toBe(ErrorCategory.TRANSIENT);
  });

  it('11. Error message containing "rate limit" → RESOURCE', () => {
    expect(ErrorHandler.categorizeError(new Error('rate limit exceeded')))
      .toBe(ErrorCategory.RESOURCE);
  });

  it('12. Error message containing "unauthorized" → AUTH', () => {
    expect(ErrorHandler.categorizeError(new Error('unauthorized access')))
      .toBe(ErrorCategory.AUTH);
  });

  it('13. Unknown error → UNKNOWN', () => {
    expect(ErrorHandler.categorizeError(new Error('something completely unexpected')))
      .toBe(ErrorCategory.UNKNOWN);
  });
});

// ─── shouldRetry ────────────────────────────────────────────────────

describe('ErrorHandler.shouldRetry', () => {
  it('14. PERMANENT error → false', () => {
    const error = new Error('invalid input format');
    expect(ErrorHandler.shouldRetry(error)).toBe(false);
  });

  it('15. AUTH error → false', () => {
    const error = new Error('unauthorized request');
    expect(ErrorHandler.shouldRetry(error)).toBe(false);
  });

  it('16. TRANSIENT error → true', () => {
    const error = new Error('connect ECONNREFUSED 127.0.0.1:3000');
    expect(ErrorHandler.shouldRetry(error)).toBe(true);
  });

  it('17. RESOURCE error → true', () => {
    const error = new Error('rate limit exceeded');
    expect(ErrorHandler.shouldRetry(error)).toBe(true);
  });

  it('18. UNKNOWN error without retryable config → false (default path only retries TRANSIENT/RESOURCE)', () => {
    const error = new Error('something completely unexpected');
    expect(ErrorHandler.shouldRetry(error)).toBe(false);
  });
});

// ─── calculateRetryDelay ───────────────────────────────────────────

describe('ErrorHandler.calculateRetryDelay', () => {
  it('19. Exponential backoff: attempt 0 → base, attempt 1 → base*2, attempt 2 → base*4', () => {
    expect(ErrorHandler.calculateRetryDelay(0, 1000, 2, 30000, 0)).toBe(1000);
    expect(ErrorHandler.calculateRetryDelay(1, 1000, 2, 30000, 0)).toBe(2000);
    expect(ErrorHandler.calculateRetryDelay(2, 1000, 2, 30000, 0)).toBe(4000);
  });

  it('20. maxDelay cap is honored', () => {
    // attempt 5 → 1000 * 2^5 = 32000, but maxDelay is 5000
    expect(ErrorHandler.calculateRetryDelay(5, 1000, 2, 5000, 0)).toBe(5000);
  });

  it('21. Jitter applies randomness', () => {
    // With Math.random() returning 0.5, jitter offset = (0.5 - 0.5) * 2 * range = 0
    const randomSpy = vi.spyOn(Math, 'random');

    randomSpy.mockReturnValue(0.5);
    const delayNoOffset = ErrorHandler.calculateRetryDelay(0, 1000, 2, 30000, 0.5);
    // jitterRange = 1000 * 0.5 = 500, randomJitter = (0.5-0.5)*2*500 = 0
    expect(delayNoOffset).toBe(1000);

    // Math.random() = 1.0 → (1.0-0.5)*2*500 = 1000 → 1000 + 1000 = 2000 (not really possible but validates formula)
    // Use 0.0 → (0.0-0.5)*2*500 = -500 → 1000 + (-500) = 500
    randomSpy.mockReturnValue(0.0);
    const delayNegJitter = ErrorHandler.calculateRetryDelay(0, 1000, 2, 30000, 0.5);
    expect(delayNegJitter).toBe(500);

    // Math.random() = 1.0 → (1.0-0.5)*2*500 = 500 → 1000 + 500 = 1500
    randomSpy.mockReturnValue(1.0);
    const delayPosJitter = ErrorHandler.calculateRetryDelay(0, 1000, 2, 30000, 0.5);
    expect(delayPosJitter).toBe(1500);

    randomSpy.mockRestore();
  });
});

// ─── TimeoutHandler.executeWithTimeout ──────────────────────────────

describe('TimeoutHandler.executeWithTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('22. Returns result when operation completes before timeout', async () => {
    const operation = () => Promise.resolve('success');
    const result = await TimeoutHandler.executeWithTimeout(operation, 5000);
    expect(result).toBe('success');
  });

  it('23. Rejects with timeout error when operation takes too long', async () => {
    const operation = () => new Promise<string>((resolve) => {
      setTimeout(() => resolve('too late'), 10000);
    });

    const promise = TimeoutHandler.executeWithTimeout(operation, 1000);

    // Advance past the timeout
    vi.advanceTimersByTime(1001);

    await expect(promise).rejects.toThrow('Operation timed out after 1000ms');
  });

  it('24. Cleanup function is called on timeout', async () => {
    const cleanupFn = vi.fn();

    const operation = () => new Promise<string>((resolve) => {
      setTimeout(() => resolve('too late'), 10000);
    });

    const promise = TimeoutHandler.executeWithTimeout(operation, 1000, cleanupFn);

    vi.advanceTimersByTime(1001);

    await expect(promise).rejects.toThrow('Operation timed out after 1000ms');
    expect(cleanupFn).toHaveBeenCalledTimes(1);
  });
});

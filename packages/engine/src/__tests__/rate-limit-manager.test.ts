import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RateLimitManager } from '../engine/RateLimitManager';

describe('RateLimitManager', () => {
  let manager: RateLimitManager;

  beforeEach(() => {
    vi.useFakeTimers();
    manager = new RateLimitManager();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows the first N calls within the window', () => {
    const limit = 3;
    expect(manager.checkLimit('tenant-a', limit)).toBe(true);
    expect(manager.checkLimit('tenant-a', limit)).toBe(true);
    expect(manager.checkLimit('tenant-a', limit)).toBe(true);
  });

  it('returns false when the per-minute limit is exceeded', () => {
    const limit = 3;
    manager.checkLimit('tenant-a', limit);
    manager.checkLimit('tenant-a', limit);
    manager.checkLimit('tenant-a', limit);

    // 4th call should be rejected
    expect(manager.checkLimit('tenant-a', limit)).toBe(false);
  });

  it('resets after the 60-second window slides', () => {
    const limit = 2;
    manager.checkLimit('tenant-a', limit);
    manager.checkLimit('tenant-a', limit);

    // Exceeded
    expect(manager.checkLimit('tenant-a', limit)).toBe(false);

    // Advance time past the window
    vi.advanceTimersByTime(60001);

    // Window should have reset — calls allowed again
    expect(manager.checkLimit('tenant-a', limit)).toBe(true);
    expect(manager.checkLimit('tenant-a', limit)).toBe(true);
  });

  it('maintains independent counters for different tenantIds', () => {
    const limit = 1;
    manager.checkLimit('tenant-a', limit);

    // tenant-a is now at limit, tenant-b should still be allowed
    expect(manager.checkLimit('tenant-a', limit)).toBe(false);
    expect(manager.checkLimit('tenant-b', limit)).toBe(true);
  });
});

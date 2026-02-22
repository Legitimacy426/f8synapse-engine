import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Semaphore, ConcurrencyManager } from '../engine/ConcurrencyManager';

describe('Semaphore', () => {
  it('resolves immediately for acquires within permit count', async () => {
    const sem = new Semaphore(2);

    const results: string[] = [];
    const p1 = sem.acquire().then(() => results.push('p1'));
    const p2 = sem.acquire().then(() => results.push('p2'));

    await Promise.resolve(); // flush microtasks
    await Promise.resolve();

    expect(results).toContain('p1');
    expect(results).toContain('p2');
  });

  it('blocks a third acquire when permits=2 until one is released', async () => {
    const sem = new Semaphore(2);

    const resolved: string[] = [];

    await sem.acquire(); // slot 1
    await sem.acquire(); // slot 2

    const blocked = sem.acquire().then(() => resolved.push('unblocked'));

    // Should still be blocked
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).not.toContain('unblocked');

    // Release one slot
    sem.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toContain('unblocked');
  });

  it('enforces sequential execution with permits=1 (second caller waits for first)', async () => {
    const sem = new Semaphore(1);
    const order: number[] = [];

    // First acquire
    await sem.acquire();
    order.push(1);

    let secondAcquired = false;
    const p2 = sem.acquire().then(() => {
      secondAcquired = true;
      order.push(2);
    });

    // Not yet acquired
    await Promise.resolve();
    expect(secondAcquired).toBe(false);

    // Release first, second should proceed
    sem.release();
    await p2;

    expect(order).toEqual([1, 2]);
    expect(secondAcquired).toBe(true);
  });
});

describe('ConcurrencyManager', () => {
  let manager: ConcurrencyManager;

  beforeEach(() => {
    manager = new ConcurrencyManager();
  });

  it('returns the same semaphore for the same tenantId', () => {
    const sem1 = manager.getOrCreate('tenant-a', 3);
    const sem2 = manager.getOrCreate('tenant-a', 3);
    expect(sem1).toBe(sem2);
  });

  it('returns different semaphores for different tenantIds', () => {
    const semA = manager.getOrCreate('tenant-a', 3);
    const semB = manager.getOrCreate('tenant-b', 3);
    expect(semA).not.toBe(semB);
  });
});

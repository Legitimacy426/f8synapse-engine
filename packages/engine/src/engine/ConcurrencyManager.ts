/**
 * Semaphore — a permit-based concurrency primitive.
 *
 * Allows up to `permits` concurrent acquirers. Excess callers queue and are
 * resolved FIFO as permits are released.
 */
export class Semaphore {
  private permits: number;
  private readonly queue: Array<() => void> = [];

  /**
   * @param permits - Maximum number of concurrent holders (must be >= 1)
   */
  constructor(permits: number) {
    if (permits < 1) throw new RangeError('Semaphore permits must be >= 1');
    this.permits = permits;
  }

  /**
   * Acquires a permit. Resolves immediately if a permit is available,
   * otherwise waits until one becomes available via `release()`.
   */
  acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
  }

  /**
   * Releases a permit. If callers are queued, the next one is unblocked;
   * otherwise the permit count is incremented.
   */
  release(): void {
    if (this.queue.length > 0) {
      const next = this.queue.shift()!;
      next();
    } else {
      this.permits++;
    }
  }
}

/**
 * ConcurrencyManager — per-tenant semaphore registry.
 *
 * Lazily creates one `Semaphore` per tenantId and returns the same instance
 * on subsequent calls. Designed to be instantiated once per WorkflowEngine
 * (i.e., per tenant) so concurrency limits are scoped correctly.
 */
export class ConcurrencyManager {
  private readonly semaphores = new Map<string, Semaphore>();

  /**
   * Returns the semaphore for `tenantId`, creating it on first call.
   *
   * @param tenantId - Unique tenant identifier
   * @param maxConcurrent - Maximum concurrent permits for this tenant
   * @returns The semaphore governing concurrency for this tenant
   */
  getOrCreate(tenantId: string, maxConcurrent: number): Semaphore {
    if (!this.semaphores.has(tenantId)) {
      this.semaphores.set(tenantId, new Semaphore(maxConcurrent));
    }
    return this.semaphores.get(tenantId)!;
  }
}

/** Duration of the sliding window in milliseconds (1 minute). */
const WINDOW_MS = 60_000;

interface WindowState {
  count: number;
  windowStart: number;
}

/**
 * RateLimitManager — sliding-window fixed-counter rate limiter keyed by tenantId.
 *
 * Each tenant gets an independent counter that resets after `WINDOW_MS`.
 * Designed to be instantiated once per WorkflowEngine (per tenant) and shared
 * across AI node invocations for per-minute cap enforcement.
 */
export class RateLimitManager {
  private readonly windows = new Map<string, WindowState>();

  /**
   * Checks whether a tenant is within their per-minute rate limit.
   *
   * - If the current window is expired (> 60 s old), the window resets.
   * - If count is below `maxPerMinute`, the call is counted and `true` is returned.
   * - Otherwise `false` is returned (rate exceeded).
   *
   * @param tenantId - Unique tenant identifier
   * @param maxPerMinute - Maximum allowed calls per minute for this tenant
   * @returns `true` if the call is allowed; `false` if the limit is exceeded
   */
  checkLimit(tenantId: string, maxPerMinute: number): boolean {
    const now = Date.now();
    const state = this.windows.get(tenantId);

    if (!state || now - state.windowStart > WINDOW_MS) {
      // First call or window expired — start a fresh window
      this.windows.set(tenantId, { count: 1, windowStart: now });
      return true;
    }

    if (state.count < maxPerMinute) {
      state.count++;
      return true;
    }

    return false;
  }
}

/**
 * Log sink port contract.
 * Accepts structured log entries from the engine kernel for persistence or forwarding.
 * Implementations may write to Convex, stdout, a file, or a remote logging service.
 *
 * The write method is intentionally synchronous — sinks are responsible for
 * buffering or batching internally if the backing store is asynchronous.
 */
export interface ILogSink {
  /**
   * Writes a structured log entry to the sink.
   * This is a synchronous fire-and-forget call from the engine's perspective.
   * @param level - Log severity level (e.g., "debug", "info", "warn", "error")
   * @param message - Human-readable log message
   * @param context - Optional key-value metadata (tenantId, workflowId, nodeId, etc.)
   */
  write(level: string, message: string, context?: Record<string, any>): void;
}

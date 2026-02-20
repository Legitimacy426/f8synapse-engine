/**
 * Scheduler port contract.
 * Registers and cancels recurring scheduled jobs using cron expressions.
 * Implementations may use Convex crons, node-cron, or external schedulers.
 */
export interface IScheduler {
  /**
   * Registers a scheduled job with the given cron expression.
   * If a job with the same jobId already exists, behaviour is implementation-defined
   * (replace or error). Callers should treat this as an upsert.
   * @param jobId - Unique identifier for this job (used for cancellation)
   * @param cronExpression - Standard cron expression (e.g., "0 * * * *" for hourly)
   * @param handler - Async function invoked on each scheduled tick
   */
  schedule(jobId: string, cronExpression: string, handler: () => Promise<void>): Promise<void>;

  /**
   * Cancels a previously registered scheduled job.
   * If the job does not exist, the call should be a no-op (idempotent).
   * @param jobId - The identifier of the job to cancel
   */
  cancel(jobId: string): Promise<void>;
}

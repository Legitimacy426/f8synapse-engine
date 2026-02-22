import * as cron from 'node-cron';
import type { IScheduler } from '@f8synapse/engine';

/**
 * IScheduler implementation backed by node-cron.
 * Supports time-based recurring workflow triggers using standard cron expressions.
 *
 * Upsert semantics: scheduling a jobId that already exists will stop the previous
 * job before registering the new one — no duplicate jobs.
 */
export class NodeCronScheduler implements IScheduler {
  private readonly tasks = new Map<string, cron.ScheduledTask>();

  /**
   * Registers a scheduled job with the given cron expression.
   * If a job with the same jobId already exists it is stopped first (upsert).
   *
   * @param jobId - Unique identifier for this job (used for cancellation)
   * @param cronExpression - Standard cron expression (e.g. "0 * * * *" for hourly)
   * @param handler - Async function invoked on each scheduled tick
   */
  async schedule(jobId: string, cronExpression: string, handler: () => Promise<void>): Promise<void> {
    // Stop existing task if re-scheduling the same jobId
    if (this.tasks.has(jobId)) {
      this.tasks.get(jobId)!.stop();
    }

    const task = cron.schedule(cronExpression, async () => {
      await handler();
    });

    this.tasks.set(jobId, task);
  }

  /**
   * Cancels a previously registered scheduled job.
   * If the job does not exist this call is a no-op (idempotent).
   *
   * @param jobId - The identifier of the job to cancel
   */
  async cancel(jobId: string): Promise<void> {
    const task = this.tasks.get(jobId);
    if (task) {
      task.stop();
      this.tasks.delete(jobId);
    }
  }

  /**
   * Stops all running scheduled jobs.
   * Should be called on application shutdown to release cron resources.
   */
  destroy(): void {
    for (const task of this.tasks.values()) {
      task.stop();
    }
    this.tasks.clear();
  }
}

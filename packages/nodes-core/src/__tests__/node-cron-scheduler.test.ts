import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock node-cron before importing the module under test
vi.mock('node-cron', () => {
  const mockStop = vi.fn();
  const mockSchedule = vi.fn().mockImplementation(() => ({
    stop: mockStop,
  }));
  return {
    default: { schedule: mockSchedule },
    schedule: mockSchedule,
    __mockStop: mockStop,
  };
});

import * as cronModule from 'node-cron';
import { NodeCronScheduler } from '../triggers/NodeCronScheduler';

describe('NodeCronScheduler', () => {
  let scheduler: NodeCronScheduler;
  let mockSchedule: ReturnType<typeof vi.fn>;
  let mockStop: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    scheduler = new NodeCronScheduler();
    mockSchedule = (cronModule as any).schedule;
    mockStop = (cronModule as any).__mockStop;
    // reset mockSchedule to return a fresh task object each call
    mockSchedule.mockImplementation(() => ({ stop: mockStop }));
  });

  describe('schedule()', () => {
    it('registers a cron job with the given expression', async () => {
      const handler = vi.fn().mockResolvedValue(undefined);
      await scheduler.schedule('job-1', '0 * * * *', handler);

      expect(mockSchedule).toHaveBeenCalledOnce();
      expect(mockSchedule).toHaveBeenCalledWith('0 * * * *', expect.any(Function));
    });

    it('invokes handler when cron tick fires', async () => {
      const handler = vi.fn().mockResolvedValue(undefined);
      await scheduler.schedule('job-1', '0 * * * *', handler);

      // Extract the tick callback registered with node-cron and invoke it
      const [, tickCallback] = mockSchedule.mock.calls[0];
      await tickCallback();

      expect(handler).toHaveBeenCalledOnce();
    });
  });

  describe('cancel()', () => {
    it('stops the scheduled task when cancelled by jobId', async () => {
      const handler = vi.fn().mockResolvedValue(undefined);
      await scheduler.schedule('job-1', '*/5 * * * *', handler);

      await scheduler.cancel('job-1');

      expect(mockStop).toHaveBeenCalledOnce();
    });

    it('removes task from internal map after cancel', async () => {
      const handler = vi.fn().mockResolvedValue(undefined);
      await scheduler.schedule('job-1', '*/5 * * * *', handler);

      await scheduler.cancel('job-1');

      // Cancelling again should be a no-op (stop not called a second time)
      await scheduler.cancel('job-1');
      expect(mockStop).toHaveBeenCalledTimes(1);
    });

    it('is a no-op when cancelling a non-existent jobId', async () => {
      // Should not throw
      await expect(scheduler.cancel('does-not-exist')).resolves.toBeUndefined();
      expect(mockStop).not.toHaveBeenCalled();
    });
  });

  describe('upsert behavior (schedule same jobId twice)', () => {
    it('stops the first task before registering a new one for the same jobId', async () => {
      const firstStop = vi.fn();
      const secondStop = vi.fn();

      mockSchedule
        .mockImplementationOnce(() => ({ stop: firstStop }))
        .mockImplementationOnce(() => ({ stop: secondStop }));

      const handler1 = vi.fn().mockResolvedValue(undefined);
      const handler2 = vi.fn().mockResolvedValue(undefined);

      await scheduler.schedule('job-1', '0 * * * *', handler1);
      await scheduler.schedule('job-1', '*/10 * * * *', handler2);

      // First task should have been stopped
      expect(firstStop).toHaveBeenCalledOnce();
      // Two schedule calls total
      expect(mockSchedule).toHaveBeenCalledTimes(2);
    });
  });

  describe('destroy()', () => {
    it('stops all running tasks on destroy', async () => {
      const stops = [vi.fn(), vi.fn(), vi.fn()];
      stops.forEach((stop, i) => {
        mockSchedule.mockImplementationOnce(() => ({ stop }));
      });

      await scheduler.schedule('job-a', '0 * * * *', vi.fn().mockResolvedValue(undefined));
      await scheduler.schedule('job-b', '*/5 * * * *', vi.fn().mockResolvedValue(undefined));
      await scheduler.schedule('job-c', '*/10 * * * *', vi.fn().mockResolvedValue(undefined));

      scheduler.destroy();

      stops.forEach(stop => {
        expect(stop).toHaveBeenCalledOnce();
      });
    });
  });
});

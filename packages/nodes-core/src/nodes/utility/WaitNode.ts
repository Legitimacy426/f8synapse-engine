import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface WaitConfig {
  duration?: number;
  seconds?: number;
  minutes?: number;
  hours?: number;
  until?: string;
}

export class WaitNode implements BaseNode {
  type = 'wait';

  async execute(config: WaitConfig, _context: NodeContext): Promise<NodeResult> {
    try {
      let delayMs = this.calculateDelay(config);

      if (delayMs < 0) {
        return {
          success: false,
          error: 'Wait duration or until time is in the past'
        };
      }

      const MAX_WAIT_MS = 60 * 60 * 1000;
      if (delayMs > MAX_WAIT_MS) {
        return {
          success: false,
          error: `Wait duration (${delayMs}ms) exceeds maximum (${MAX_WAIT_MS}ms)`
        };
      }

      logger.info(`Waiting for ${delayMs}ms`);

      const startTime = Date.now();
      await this.sleep(delayMs);
      const elapsedTime = Date.now() - startTime;

      logger.info(`Wait completed after ${elapsedTime}ms`);

      return {
        success: true,
        data: {
          plannedDuration: delayMs,
          actualDuration: elapsedTime,
          unit: this.getUnit(config),
          resumedAt: new Date().toISOString()
        }
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Wait node failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: WaitConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    const hasDuration =
      config.duration !== undefined ||
      config.seconds !== undefined ||
      config.minutes !== undefined ||
      config.hours !== undefined ||
      config.until !== undefined;

    if (!hasDuration) {
      errors.push('At least one of duration, seconds, minutes, hours, or until is required');
    }

    if (config.duration !== undefined && (config.duration < 0 || !Number.isInteger(config.duration))) {
      errors.push('Duration must be a non-negative integer (milliseconds)');
    }

    if (config.seconds !== undefined && (config.seconds < 0 || !Number.isInteger(config.seconds))) {
      errors.push('Seconds must be a non-negative integer');
    }

    if (config.minutes !== undefined && (config.minutes < 0 || !Number.isInteger(config.minutes))) {
      errors.push('Minutes must be a non-negative integer');
    }

    if (config.hours !== undefined && (config.hours < 0 || !Number.isInteger(config.hours))) {
      errors.push('Hours must be a non-negative integer');
    }

    if (config.until !== undefined) {
      try {
        const untilTime = new Date(config.until).getTime();
        if (isNaN(untilTime)) {
          errors.push('Until must be a valid ISO timestamp');
        }
      } catch {
        errors.push('Until must be a valid ISO timestamp');
      }
    }

    const durationParams = [
      config.duration,
      config.seconds,
      config.minutes,
      config.hours
    ].filter(p => p !== undefined);

    if (durationParams.length > 1 && config.until === undefined) {
      errors.push('Provide only one of: duration, seconds, minutes, or hours');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  private calculateDelay(config: WaitConfig): number {
    if (config.duration !== undefined) {
      return config.duration;
    }

    if (config.seconds !== undefined) {
      return config.seconds * 1000;
    }

    if (config.minutes !== undefined) {
      return config.minutes * 60 * 1000;
    }

    if (config.hours !== undefined) {
      return config.hours * 60 * 60 * 1000;
    }

    if (config.until !== undefined) {
      const untilTime = new Date(config.until).getTime();
      const delayMs = untilTime - Date.now();
      return delayMs;
    }

    return 0;
  }

  private getUnit(config: WaitConfig): string {
    if (config.duration !== undefined) return 'milliseconds';
    if (config.seconds !== undefined) return 'seconds';
    if (config.minutes !== undefined) return 'minutes';
    if (config.hours !== undefined) return 'hours';
    if (config.until !== undefined) return 'until';
    return 'unknown';
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

const _default: WaitNode = new WaitNode();
export default _default;

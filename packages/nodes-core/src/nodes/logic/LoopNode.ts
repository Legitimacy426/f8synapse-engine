import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface LoopConfig {
  items: any[];
  itemVariable?: string;
  indexVariable?: string;
  maxIterations?: number;
}

export class LoopNode implements BaseNode {
  type = 'loop';

  async execute(config: LoopConfig, context: NodeContext): Promise<NodeResult> {
    try {
      const {
        items,
        itemVariable = 'item',
        indexVariable = 'index',
        maxIterations = 10000
      } = config;

      logger.info(`Starting loop with ${Array.isArray(items) ? items.length : 0} items`);

      if (!Array.isArray(items)) {
        return {
          success: false,
          error: 'Items must be an array'
        };
      }

      if (items.length === 0) {
        logger.info('Loop has no items, skipping');
        return {
          success: true,
          data: {
            itemsProcessed: 0,
            results: [],
            skipped: true
          }
        };
      }

      if (items.length > maxIterations) {
        return {
          success: false,
          error: `Loop size (${items.length}) exceeds maximum iterations (${maxIterations})`
        };
      }

      const results: any[] = [];
      const iterationContexts: Array<Record<string, any>> = [];

      for (let i = 0; i < items.length; i++) {
        const iterationContext: Record<string, any> = {
          ...context.variables,
          [itemVariable]: items[i],
          [indexVariable]: i,
          loop_index: i,
          loop_item: items[i],
          loop_total: items.length,
          loop_first: i === 0,
          loop_last: i === items.length - 1
        };

        iterationContexts.push(iterationContext);
        results.push({
          index: i,
          item: items[i],
          variables: iterationContext
        });
      }

      logger.info(`Loop prepared ${items.length} iterations`);

      return {
        success: true,
        data: {
          itemsProcessed: items.length,
          results,
          iterationContexts,
          loopMetadata: {
            itemVariableName: itemVariable,
            indexVariableName: indexVariable,
            totalIterations: items.length,
            executedAt: new Date().toISOString()
          }
        }
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Loop execution failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: LoopConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.items) {
      errors.push('Items array is required');
    } else if (!Array.isArray(config.items)) {
      errors.push('Items must be an array');
    }

    if (config.maxIterations !== undefined && (config.maxIterations < 1 || config.maxIterations > 1000000)) {
      errors.push('Max iterations must be between 1 and 1,000,000');
    }

    if (config.itemVariable !== undefined && typeof config.itemVariable !== 'string') {
      errors.push('Item variable name must be a string');
    }

    if (config.indexVariable !== undefined && typeof config.indexVariable !== 'string') {
      errors.push('Index variable name must be a string');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

const _default: LoopNode = new LoopNode();
export default _default;

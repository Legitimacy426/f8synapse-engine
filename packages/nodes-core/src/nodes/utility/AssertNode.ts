import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface AssertionRule {
  name: string;
  condition: string;
  errorMessage?: string;
}

export interface AssertConfig {
  assertions: AssertionRule[];
  stopOnFirstFailure?: boolean;
  data?: any;
}

export class AssertNode implements BaseNode {
  type = 'assert';

  async execute(
    config: Record<string, any>,
    context: NodeContext,
    _tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const {
      assertions,
      stopOnFirstFailure = true,
      data = context.previousResults,
    } = config as AssertConfig;
    try {

      if (!assertions || assertions.length === 0) {
        return {
          success: false,
          error: 'At least one assertion is required'
        };
      }

      logger.info(`Running ${assertions.length} assertions`);

      const results: Array<{
        name: string;
        passed: boolean;
        condition: string;
        errorMessage?: string;
      }> = [];

      for (const assertion of assertions) {
        try {
          const passed = this.evaluateCondition(assertion.condition, data, context.variables);

          results.push({
            name: assertion.name,
            passed,
            condition: assertion.condition,
            errorMessage: !passed ? assertion.errorMessage || `Assertion failed: ${assertion.condition}` : undefined
          });

          if (!passed) {
            logger.warn(`Assertion failed: ${assertion.name} - ${assertion.condition}`);
            if (stopOnFirstFailure) {
              break;
            }
          }
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          results.push({
            name: assertion.name,
            passed: false,
            condition: assertion.condition,
            errorMessage: `Error evaluating assertion: ${errorMsg}`
          });

          if (stopOnFirstFailure) {
            break;
          }
        }
      }

      const allPassed = results.every(r => r.passed);
      const passedCount = results.filter(r => r.passed).length;
      const failedCount = results.filter(r => !r.passed).length;

      logger.info(`Assertion results: ${passedCount} passed, ${failedCount} failed`);

      if (!allPassed) {
        const failedAssertions = results.filter(r => !r.passed);
        const errorMessage = failedAssertions
          .map(r => `${r.name}: ${r.errorMessage}`)
          .join('; ');

        return {
          success: false,
          error: errorMessage,
          data: {
            assertions: results,
            passed: passedCount,
            failed: failedCount,
            total: assertions.length
          }
        };
      }

      return {
        success: true,
        data: {
          assertions: results,
          passed: passedCount,
          failed: failedCount,
          total: assertions.length,
          allPassed: true,
          validatedAt: new Date().toISOString()
        }
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Assert node failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: AssertConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.assertions) {
      errors.push('Assertions array is required');
      return { valid: false, errors };
    }

    if (!Array.isArray(config.assertions)) {
      errors.push('Assertions must be an array');
      return { valid: false, errors };
    }

    if (config.assertions.length === 0) {
      errors.push('At least one assertion is required');
    }

    config.assertions.forEach((assertion, index) => {
      if (!assertion.name) {
        errors.push(`Assertion ${index}: name is required`);
      }

      if (!assertion.condition) {
        errors.push(`Assertion ${index}: condition is required`);
      }
    });

    return {
      valid: errors.length === 0,
      errors
    };
  }

  private evaluateCondition(condition: string, data: any, variables: Record<string, any>): boolean {
    try {
      let evaluatedCondition = this.replaceVariables(condition, data, variables);

      if (evaluatedCondition.includes('===')) {
        const [left, right] = evaluatedCondition.split('===').map(s => s.trim());
        return this.parseValue(left) === this.parseValue(right);
      }

      if (evaluatedCondition.includes('!==')) {
        const [left, right] = evaluatedCondition.split('!==').map(s => s.trim());
        return this.parseValue(left) !== this.parseValue(right);
      }

      if (evaluatedCondition.includes('>=')) {
        const [left, right] = evaluatedCondition.split('>=').map(s => s.trim());
        return Number(this.parseValue(left)) >= Number(this.parseValue(right));
      }

      if (evaluatedCondition.includes('<=')) {
        const [left, right] = evaluatedCondition.split('<=').map(s => s.trim());
        return Number(this.parseValue(left)) <= Number(this.parseValue(right));
      }

      if (evaluatedCondition.includes('>')) {
        const [left, right] = evaluatedCondition.split('>').map(s => s.trim());
        return Number(this.parseValue(left)) > Number(this.parseValue(right));
      }

      if (evaluatedCondition.includes('<')) {
        const [left, right] = evaluatedCondition.split('<').map(s => s.trim());
        return Number(this.parseValue(left)) < Number(this.parseValue(right));
      }

      return Boolean(this.parseValue(evaluatedCondition));
    } catch (error) {
      logger.error(`Condition evaluation error: ${error}`);
      throw error;
    }
  }

  private replaceVariables(condition: string, data: any, variables: Record<string, any>): string {
    let resolved = condition.replace(/\{\{([^}]+)\}\}/g, (match, varName) => {
      const trimmedVarName = varName.trim();
      const value = this.getNestedValue(data, trimmedVarName);
      return value !== undefined ? String(value) : match;
    });

    resolved = resolved.replace(/\{\{([^}]+)\}\}/g, (match, varName) => {
      const trimmedVarName = varName.trim();
      const value = this.getNestedValue(variables, trimmedVarName);
      return value !== undefined ? String(value) : match;
    });

    return resolved;
  }

  private getNestedValue(obj: any, path: string): any {
    if (!path || obj === null || obj === undefined) return obj;

    return path.split('.').reduce((current, key) => {
      return current?.[key];
    }, obj);
  }

  private parseValue(value: string): any {
    value = String(value).trim();

    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      return value.slice(1, -1);
    }

    if (!isNaN(Number(value)) && value !== '') {
      return Number(value);
    }

    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;

    return value;
  }
}

const _default: AssertNode = new AssertNode();
export default _default;

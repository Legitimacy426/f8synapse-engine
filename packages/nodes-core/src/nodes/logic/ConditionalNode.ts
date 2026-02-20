import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface ConditionalConfig {
  condition: string | boolean;
  then: string;
  else?: string;
  data?: any;
}

export class ConditionalNode implements BaseNode {
  type = 'conditional';

  async execute(
    config: Record<string, any>,
    context: NodeContext,
    _tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const {
      condition,
      then: thenNode,
      else: elseNode,
      data,
    } = config as ConditionalConfig;
    try {

      logger.info(`Evaluating condition: ${condition}`);

      // Prepare context for evaluation (variables + previous results)
      // We merge them so variables can reference results if needed
      // although the Orchestrator usually resolves this beforehand.
      const evaluationContext = {
        ...context.variables,
        ...context.previousResults,
        ...(data || {})
      };

      // Evaluate the condition
      const conditionResult = this.evaluateCondition(condition, evaluationContext);

      logger.info(`Condition result: ${conditionResult}`);

      // Determine next node based on condition result
      const nextNode = conditionResult ? thenNode : elseNode;

      if (!nextNode) {
        return {
          success: true,
          data: { conditionResult, evaluatedCondition: condition }
          // nextNode omitted when undefined to end execution
        };
      }

      return {
        success: true,
        data: { conditionResult, evaluatedCondition: condition },
        nextNode: nextNode
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Conditional evaluation failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: ConditionalConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (config.condition === undefined || config.condition === null) {
      errors.push('Condition is required');
    }

    if (!config.then) {
      errors.push('Then node is required');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  private evaluateCondition(condition: string | boolean, context: any): boolean {
    // If condition is already a boolean (e.g. resolved by Orchestrator), return it
    if (typeof condition === 'boolean') {
      return condition;
    }

    try {
      // Replace variable references with actual values
      let evaluatedCondition = this.replaceVariables(condition, context);

      // Handle different condition types
      // IMPORTANT: Boolean logic (&&, ||) must be checked FIRST as they have
      // lower precedence - we need to split on them first, then evaluate each part

      // Boolean logic - check these FIRST (lowest precedence)
      if (evaluatedCondition.includes('&&')) {
        const conditions = evaluatedCondition.split('&&').map(s => s.trim());
        return conditions.every(cond => this.evaluateCondition(cond, context));
      }

      if (evaluatedCondition.includes('||')) {
        const conditions = evaluatedCondition.split('||').map(s => s.trim());
        return conditions.some(cond => this.evaluateCondition(cond, context));
      }

      // Equality checks
      if (evaluatedCondition.includes('===')) {
        const [left, right] = evaluatedCondition.split('===').map(s => s.trim());
        return this.parseValue(left) === this.parseValue(right);
      }

      if (evaluatedCondition.includes('!==')) {
        const [left, right] = evaluatedCondition.split('!==').map(s => s.trim());
        return this.parseValue(left) !== this.parseValue(right);
      }

      if (evaluatedCondition.includes('==')) {
        const [left, right] = evaluatedCondition.split('==').map(s => s.trim());
        return this.parseValue(left) == this.parseValue(right);
      }

      if (evaluatedCondition.includes('!=')) {
        const [left, right] = evaluatedCondition.split('!=').map(s => s.trim());
        return this.parseValue(left) != this.parseValue(right);
      }

      // Numeric comparisons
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

      // String contains
      if (evaluatedCondition.includes('contains')) {
        const [left, right] = evaluatedCondition.split('contains').map(s => s.trim());
        const leftVal = String(this.parseValue(left)).toLowerCase();
        const rightVal = String(this.parseValue(right)).toLowerCase();
        return leftVal.includes(rightVal);
      }

      // Array includes
      if (evaluatedCondition.includes('includes')) {
        const [left, right] = evaluatedCondition.split('includes').map(s => s.trim());
        const leftVal = this.parseValue(left);
        const rightVal = this.parseValue(right);
        return Array.isArray(leftVal) && leftVal.includes(rightVal);
      }

      // Existence checks
      if (evaluatedCondition === 'exists' || evaluatedCondition === 'defined') {
        return context !== undefined && context !== null;
      }

      if (evaluatedCondition === 'empty') {
        return !context ||
          (Array.isArray(context) && context.length === 0) ||
          (typeof context === 'object' && Object.keys(context).length === 0) ||
          (typeof context === 'string' && context.trim() === '');
      }

      // Default: treat as boolean value
      return Boolean(this.parseValue(evaluatedCondition));

    } catch (error) {
      logger.warn(`Condition evaluation error: ${error}. Defaulting to false.`);
      return false;
    }
  }

  private replaceVariables(condition: string, context: any): string {
    // Replace {{variable}} patterns with actual values
    return condition.replace(/\{\{([^}]+)\}\}/g, (match, varName) => {
      const value = this.getNestedValue(context, varName.trim());
      return value !== undefined ? String(value) : match;
    });
  }

  private getNestedValue(obj: any, path: string): any {
    if (!path) return obj;

    // Handle array notation: data[0], data.items[0].name
    const pathParts = path.split(/[\.\[\]]+/).filter(part => part !== '');

    return pathParts.reduce((current, key) => {
      if (current === null || current === undefined) return undefined;

      // Handle numeric array indices
      if (!isNaN(Number(key))) {
        return current[Number(key)];
      }

      return current[key];
    }, obj);
  }

  private parseValue(value: string): any {
    value = String(value).trim();

    // Remove quotes from strings
    if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) {
      return value.slice(1, -1);
    }

    // Parse numbers
    if (!isNaN(Number(value)) && value !== '') {
      return Number(value);
    }

    // Parse booleans
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;
    if (value === 'undefined') return undefined;

    return value;
  }
}

const _default: ConditionalNode = new ConditionalNode();
export default _default;

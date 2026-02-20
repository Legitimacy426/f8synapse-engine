import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface DataTransformConfig {
  operation: 'map' | 'filter' | 'reduce' | 'sort' | 'group' | 'extract' | 'merge' | 'count' | 'slice' | 'unique' | 'flatten' | 'join';
  data: any;
  expression?: string;
  key?: string;
  value?: any;
  fields?: string[];
  limit?: number; // For slice
  offset?: number; // For slice
  separator?: string; // For join
}

export class DataTransformNode implements BaseNode {
  type = 'data_transform';

  async execute(
    config: Record<string, any>,
    context: NodeContext,
    _tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const {
      operation,
      data,
      expression,
      key,
      value,
      fields,
    } = config as DataTransformConfig;
    try {

      logger.info(`Executing data transform: ${operation}`);

      // If no data is provided, try to use the last result from context
      const inputData = data !== undefined && data !== null 
        ? data 
        : context.variables.last_result;

      if (inputData === undefined || inputData === null) {
        return {
          success: false,
          error: 'No data provided and no previous result available',
        };
      }

      let result;

      switch (operation) {
        case 'map':
          result = this.mapData(inputData, expression);
          break;
        case 'filter':
          result = this.filterData(inputData, expression);
          break;
        case 'reduce':
          result = this.reduceData(inputData, expression);
          break;
        case 'sort':
          result = this.sortData(inputData, key);
          break;
        case 'group':
          result = this.groupData(inputData, key);
          break;
        case 'extract':
          result = this.extractFields(inputData, fields);
          break;
        case 'merge':
          result = this.mergeData(inputData, value);
          break;
        case 'count':
          result = this.countData(inputData);
          break;
        case 'slice':
          result = this.sliceData(inputData, (config as any).offset, (config as any).limit);
          break;
        case 'unique':
          result = this.uniqueData(inputData, key);
          break;
        case 'flatten':
          result = this.flattenData(inputData);
          break;
        case 'join':
          result = this.joinData(inputData, (config as any).separator);
          break;
        default:
          return {
            success: false,
            error: `Unsupported operation: ${operation}`,
          };
      }

      logger.info(`Data transform completed: ${operation}`);

      return {
        success: true,
        data: result,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Data transform failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  validate(config: DataTransformConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.operation) {
      errors.push('Operation is required');
    }

    const validOperations = [
      'map', 'filter', 'reduce', 'sort', 'group', 'extract', 'merge', 'count',
      'slice', 'unique', 'flatten', 'join'
    ];

    if (!validOperations.includes(config.operation)) {
      errors.push(`Operation must be one of: ${validOperations.join(', ')}`);
    }

    // Data is now optional - it can come from the previous node result
    // No validation error if data is missing - will be checked at runtime

    // Validate operation-specific requirements
    if (['map', 'filter', 'reduce'].includes(config.operation) && !config.expression) {
      errors.push(`Expression is required for ${config.operation} operation`);
    }

    if (['sort', 'group'].includes(config.operation) && !config.key) {
      errors.push(`Key is required for ${config.operation} operation`);
    }

    if (config.operation === 'extract' && (!config.fields || config.fields.length === 0)) {
      errors.push('Fields array is required for extract operation');
    }

    if (config.operation === 'merge' && config.value === undefined) {
      errors.push('Value is required for merge operation');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  private mapData(data: any, expression?: string): any {
    if (!Array.isArray(data)) {
      throw new Error('Map operation requires array data');
    }

    if (!expression) {
      return data;
    }

    // Simple expression evaluation for common patterns
    return data.map((item) => this.evaluateExpression(expression, item));
  }

  private filterData(data: any, expression?: string): any {
    if (!Array.isArray(data)) {
      throw new Error('Filter operation requires array data');
    }

    if (!expression) {
      return data;
    }

    return data.filter((item) => this.evaluateCondition(expression, item));
  }

  private reduceData(data: any, expression?: string): any {
    if (!Array.isArray(data)) {
      throw new Error('Reduce operation requires array data');
    }

    if (!expression) {
      return data;
    }

    // Simple reduce operations
    if (expression === 'sum') {
      return data.reduce((sum, item) => sum + (Number(item) || 0), 0);
    }

    if (expression === 'count') {
      return data.length;
    }

    if (expression === 'avg') {
      const sum = data.reduce((sum, item) => sum + (Number(item) || 0), 0);
      return sum / data.length;
    }

    if (expression === 'max') {
      return Math.max(...data.map((item) => Number(item) || 0));
    }

    if (expression === 'min') {
      return Math.min(...data.map((item) => Number(item) || 0));
    }

    // Custom reduce with expression
    return data.reduce((acc, item) => this.evaluateExpression(expression, { acc, item }));
  }

  private sortData(data: any, key?: string): any {
    if (!Array.isArray(data)) {
      throw new Error('Sort operation requires array data');
    }

    return [...data].sort((a, b) => {
      if (!key) {
        // Sort primitive values
        return a > b ? 1 : a < b ? -1 : 0;
      }

      // Sort by object property
      const aVal = this.getNestedValue(a, key);
      const bVal = this.getNestedValue(b, key);

      return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
    });
  }

  private groupData(data: any, key?: string): any {
    if (!Array.isArray(data)) {
      throw new Error('Group operation requires array data');
    }

    if (!key) {
      throw new Error('Group operation requires a key');
    }

    return data.reduce(
      (groups, item) => {
        const groupKey = this.getNestedValue(item, key);
        if (!groups[groupKey]) {
          groups[groupKey] = [];
        }
        groups[groupKey].push(item);
        return groups;
      },
      {} as Record<string, any[]>
    );
  }

  private extractFields(data: any, fields?: string[]): any {
    if (!fields) {
      return data;
    }

    if (Array.isArray(data)) {
      return data.map((item) => this.extractFromObject(item, fields));
    } else if (typeof data === 'object' && data !== null) {
      return this.extractFromObject(data, fields);
    }

    return data;
  }

  private mergeData(data: any, value: any): any {
    if (Array.isArray(data) && Array.isArray(value)) {
      return [...data, ...value];
    }

    if (typeof data === 'object' && typeof value === 'object' && data !== null && value !== null) {
      return { ...data, ...value };
    }

    throw new Error('Merge operation requires compatible data types');
  }

  private countData(data: any): number {
    if (Array.isArray(data)) {
      return data.length;
    }
    
    if (typeof data === 'string') {
      return data.length;
    }
    
    if (typeof data === 'object' && data !== null) {
      return Object.keys(data).length;
    }

    return 0; // Default for null/undefined/numbers
  }

  private sliceData(data: any, offset: number = 0, limit?: number): any[] | string {
    const start = Number(offset) || 0;
    const end = limit !== undefined ? start + Number(limit) : undefined;

    if (Array.isArray(data) || typeof data === 'string') {
      return data.slice(start, end);
    }
    return data;
  }

  private uniqueData(data: any, key?: string): any[] {
    if (!Array.isArray(data)) {
      return data; // Can't deduplicate non-array
    }

    if (!key) {
      return [...new Set(data)];
    }

    // Deduplicate by object key
    const seen = new Set();
    return data.filter(item => {
      const val = this.getNestedValue(item, key);
      if (seen.has(val)) return false;
      seen.add(val);
      return true;
    });
  }

  private flattenData(data: any): any[] {
    if (Array.isArray(data)) {
      return data.flat(Infinity); // Deep flatten
    }
    return data;
  }

  private joinData(data: any, separator: string = ','): string {
    if (Array.isArray(data)) {
      return data.join(separator);
    }
    return String(data);
  }

  private evaluateExpression(expression: string, context: any): any {
    // Simple expression evaluation for common patterns
    // In production, you'd use a proper expression parser like JsonPath or similar

    if (expression.includes('.')) {
      // Handle nested property access: "item.name" or "item.user.email"
      return this.getNestedValue(context, expression.replace(/^(item|data)\./, ''));
    }

    if (expression === 'item') {
      return context;
    }

    if (expression === 'item.length') {
      return Array.isArray(context) ? context.length : String(context).length;
    }

    // Simple transformations
    if (expression === 'item.toUpperCase()') {
      return String(context).toUpperCase();
    }

    if (expression === 'item.toLowerCase()') {
      return String(context).toLowerCase();
    }

    // Return expression as-is for now (could be enhanced with a proper parser)
    return expression;
  }

  private evaluateCondition(condition: string, item: any): boolean {
    // Simple condition evaluation
    // Examples: "item.score > 80", "item.status === 'active'"

    // Check for === and !== first (before checking for =)
    if (condition.includes('===')) {
      const [left, right] = condition.split('===').map((s) => s.trim());
      const leftVal = this.getValueFromPath(left, item);
      const rightVal = this.parseValue(right);
      return leftVal === rightVal;
    }

    if (condition.includes('!==')) {
      const [left, right] = condition.split('!==').map((s) => s.trim());
      const leftVal = this.getValueFromPath(left, item);
      const rightVal = this.parseValue(right);
      return leftVal !== rightVal;
    }

    // Check for >= and <= before > and < (order matters!)
    if (condition.includes('>=')) {
      const [left, right] = condition.split('>=').map((s) => s.trim());
      const leftVal = this.getValueFromPath(left, item);
      const rightVal = this.parseValue(right);
      return Number(leftVal) >= Number(rightVal);
    }

    if (condition.includes('<=')) {
      const [left, right] = condition.split('<=').map((s) => s.trim());
      const leftVal = this.getValueFromPath(left, item);
      const rightVal = this.parseValue(right);
      return Number(leftVal) <= Number(rightVal);
    }

    if (condition.includes('>')) {
      const [left, right] = condition.split('>').map((s) => s.trim());
      const leftVal = this.getValueFromPath(left, item);
      const rightVal = this.parseValue(right);
      return Number(leftVal) > Number(rightVal);
    }

    if (condition.includes('<')) {
      const [left, right] = condition.split('<').map((s) => s.trim());
      const leftVal = this.getValueFromPath(left, item);
      const rightVal = this.parseValue(right);
      return Number(leftVal) < Number(rightVal);
    }

    return Boolean(item);
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  private getValueFromPath(path: string, context: any): any {
    if (path === 'item') return context;
    if (path.startsWith('item.')) {
      return this.getNestedValue(context, path.replace('item.', ''));
    }
    return path;
  }

  private parseValue(value: string): any {
    value = value.trim();

    // Remove quotes from strings
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      return value.slice(1, -1);
    }

    // Parse numbers
    if (!isNaN(Number(value))) {
      return Number(value);
    }

    // Parse booleans
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;

    return value;
  }

  private extractFromObject(obj: any, fields: string[]): any {
    const result: any = {};
    fields.forEach((field) => {
      if (field.includes('.')) {
        result[field] = this.getNestedValue(obj, field);
      } else {
        result[field] = obj[field];
      }
    });
    return result;
  }
}

const _default: DataTransformNode = new DataTransformNode();
export default _default;

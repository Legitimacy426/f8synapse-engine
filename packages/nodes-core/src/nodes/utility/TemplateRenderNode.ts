import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface TemplateRenderConfig {
  template: string;
  variables: Record<string, any>;
  format?: 'text' | 'html' | 'markdown';
  options?: {
    escapeHtml?: boolean;
    preserveWhitespace?: boolean;
    fallbackValue?: string;
  };
}

export class TemplateRenderNode implements BaseNode {
  type = 'template_render';

  async execute(
    config: Record<string, any>,
    context: NodeContext,
    _tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const {
      template,
      variables,
      format = 'text',
      options = {},
    } = config as TemplateRenderConfig;
    try {
      
      logger.info(`Rendering template (format: ${format})`);

      if (!template) {
        return {
          success: false,
          error: 'Template is required'
        };
      }

      const {
        escapeHtml = format === 'html',
        preserveWhitespace = false,
        fallbackValue = '[MISSING]'
      } = options;

      // Merge context variables with provided variables
      const allVariables = {
        ...context.variables,
        ...variables,
        // Add some useful built-in variables
        current_date: new Date().toISOString().split('T')[0],
        current_datetime: new Date().toISOString(),
        execution_id: context.executionId,
        workflow_id: context.workflowId
      };

      // Render the template
      const rendered = this.renderTemplate(template, allVariables, {
        escapeHtml,
        preserveWhitespace,
        fallbackValue
      });

      // Apply format-specific post-processing
      const processed = this.applyFormatting(rendered, format);

      logger.info(`Template rendered successfully (${template.length} → ${processed.length} chars)`);
      
      return {
        success: true,
        data: {
          rendered: processed,
          template: template,
          variables: allVariables
        }
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Template rendering failed: ${errorMessage}`);
      
      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: TemplateRenderConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.template) {
      errors.push('Template is required');
    }

    // Variables are optional in config since they can come from context
    if (config.variables !== undefined && typeof config.variables !== 'object') {
      errors.push('Variables must be an object when provided');
    }

    if (config.format && !['text', 'html', 'markdown'].includes(config.format)) {
      errors.push('Format must be one of: text, html, markdown');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  private renderTemplate(
    template: string, 
    variables: Record<string, any>, 
    options: { escapeHtml: boolean; preserveWhitespace: boolean; fallbackValue: string }
  ): string {
    let result = template;

    // Handle nested object access (e.g., {{user.name}}, {{skills.technical.0}})
    result = result.replace(/\{\{([^}]+)\}\}/g, (_match, path) => {
      const trimmedPath = path.trim();
      
      // Handle conditional expressions {{condition ? value1 : value2}}
      if (trimmedPath.includes('?')) {
        return this.handleConditionalExpression(trimmedPath, variables, options.fallbackValue);
      }

      // Handle array operations {{array|join:', '}}
      if (trimmedPath.includes('|')) {
        return this.handleFilterExpression(trimmedPath, variables, options.fallbackValue);
      }

      // Regular variable substitution
      const value = this.getNestedValue(variables, trimmedPath);
      
      if (value === undefined || value === null) {
        return options.fallbackValue;
      }

      let stringValue = this.formatValue(value);
      
      if (options.escapeHtml) {
        stringValue = this.escapeHtml(stringValue);
      }

      return stringValue;
    });

    // Handle whitespace preservation
    if (!options.preserveWhitespace) {
      result = result.replace(/\s+/g, ' ').trim();
    }

    return result;
  }

  private handleConditionalExpression(expression: string, variables: Record<string, any>, fallback: string): string {
    try {
      const conditionMatch = expression.match(/(.+?)\s*\?\s*(.+?)\s*:\s*(.+)/);
      if (!conditionMatch) {
        return fallback;
      }

      const [, condition, trueValue, falseValue] = conditionMatch;
      const conditionResult = this.evaluateCondition(condition.trim(), variables);
      const selectedValue = conditionResult ? trueValue.trim() : falseValue.trim();
      
      // Remove quotes if present
      const cleanValue = selectedValue.replace(/^['"]|['"]$/g, '');
      
      // Try to resolve as variable if it doesn't look like a literal
      if (!selectedValue.match(/^['"]/) && this.getNestedValue(variables, cleanValue) !== undefined) {
        return this.formatValue(this.getNestedValue(variables, cleanValue));
      }
      
      return cleanValue;
    } catch (error) {
      return fallback;
    }
  }

  private handleFilterExpression(expression: string, variables: Record<string, any>, fallback: string): string {
    try {
      const [varPath, filter] = expression.split('|').map(s => s.trim());
      const value = this.getNestedValue(variables, varPath);
      
      if (value === undefined || value === null) {
        return fallback;
      }

      return this.applyFilter(value, filter);
    } catch (error) {
      return fallback;
    }
  }

  private evaluateCondition(condition: string, variables: Record<string, any>): boolean {
    try {
      // Simple condition evaluation
      const operatorMatch = condition.match(/(.+?)\s*(==|!=|>|<|>=|<=)\s*(.+)/);
      if (operatorMatch) {
        const [, left, operator, right] = operatorMatch;
        const leftValue = this.getNestedValue(variables, left.trim());
        const rightValue = right.trim().replace(/^['"]|['"]$/g, ''); // Remove quotes
        
        switch (operator) {
          case '==': return leftValue == rightValue;
          case '!=': return leftValue != rightValue;
          case '>': return Number(leftValue) > Number(rightValue);
          case '<': return Number(leftValue) < Number(rightValue);
          case '>=': return Number(leftValue) >= Number(rightValue);
          case '<=': return Number(leftValue) <= Number(rightValue);
          default: return false;
        }
      }
      
      // Simple truthiness check
      const value = this.getNestedValue(variables, condition);
      return Boolean(value);
    } catch (error) {
      return false;
    }
  }

  private applyFilter(value: any, filter: string): string {
    try {
      if (filter.startsWith('join:')) {
        const separator = filter.substring(5).replace(/^['"]|['"]$/g, '');
        if (Array.isArray(value)) {
          return value.join(separator);
        }
        return String(value);
      }

      if (filter === 'length') {
        if (Array.isArray(value) || typeof value === 'string') {
          return String(value.length);
        }
        return '0';
      }

      if (filter === 'uppercase') {
        return String(value).toUpperCase();
      }

      if (filter === 'lowercase') {
        return String(value).toLowerCase();
      }

      if (filter === 'capitalize') {
        return String(value).charAt(0).toUpperCase() + String(value).slice(1);
      }

      if (filter.startsWith('slice:')) {
        const params = filter.substring(6).split(',').map(p => parseInt(p.trim()));
        if (Array.isArray(value)) {
          return JSON.stringify(value.slice(params[0], params[1]));
        }
        return String(value).slice(params[0], params[1]);
      }

      return this.formatValue(value);
    } catch (error) {
      return this.formatValue(value);
    }
  }

  private getNestedValue(obj: any, path: string): any {
    if (!path) return obj;
    
    return path.split('.').reduce((current, key) => {
      if (current === null || current === undefined) return undefined;
      
      // Handle array access like skills.0
      if (Array.isArray(current) && /^\d+$/.test(key)) {
        return current[parseInt(key)];
      }
      
      return current[key];
    }, obj);
  }

  private formatValue(value: any): string {
    if (value === null || value === undefined) {
      return '';
    }
    
    if (Array.isArray(value)) {
      return value.map(item => this.formatValue(item)).join(', ');
    }
    
    if (typeof value === 'object') {
      return JSON.stringify(value, null, 2);
    }
    
    return String(value);
  }

  private escapeHtml(text: string): string {
    const htmlEscapes: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#x27;'
    };
    
    return text.replace(/[&<>"']/g, char => htmlEscapes[char]);
  }

  private applyFormatting(text: string, format: string): string {
    switch (format) {
      case 'html':
        // Convert line breaks to <br> tags for HTML
        return text.replace(/\n/g, '<br>\n');
      
      case 'markdown':
        // No special processing needed for markdown
        return text;
      
      case 'text':
      default:
        return text;
    }
  }

}

const _default: TemplateRenderNode = new TemplateRenderNode();
export default _default;

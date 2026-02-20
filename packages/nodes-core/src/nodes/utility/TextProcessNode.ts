import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface TextProcessConfig {
  operation: 'to_upper' | 'to_lower' | 'trim' | 'replace' | 'split' | 'truncate' | 'count' | 'count_words' | 'regex_match';
  text: any; // Can be string, number, or array (for join operations in future)
  options?: {
    search?: string;
    replace?: string;
    separator?: string;
    length?: number;
    regex?: string;
    flags?: string;
    ellipsis?: boolean;
  };
}

export class TextProcessNode implements BaseNode {
  type = 'text_process';

  async execute(
    config: Record<string, any>,
    _context: NodeContext,
    _tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const {
      operation,
      text,
      options = {},
    } = config as TextProcessConfig;

    try {
      logger.info(`Processing text with operation: ${operation}`);

      // Handle input: Ensure we have a string to work with (unless it's null/undefined which we might want to handle gracefully)
      // For generic text processing, we usually want to coerce input to string.
      let processingText: string = '';
      
      if (text === undefined || text === null) {
         // Some operations might accept empty input, others might fail.
         // Let's default to empty string but log warning?
         // Or fail if strict.
         // Given previous error "Text input is required", strict seems to be the legacy behavior.
         // But for a generic node, handling empty string is often better.
         processingText = '';
      } else if (typeof text === 'object') {
        processingText = JSON.stringify(text);
      } else {
        processingText = String(text);
      }

      let result: any;

      switch (operation) {
        case 'to_upper':
          result = processingText.toUpperCase();
          break;
        case 'to_lower':
          result = processingText.toLowerCase();
          break;
        case 'trim':
          result = processingText.trim();
          break;
        case 'replace':
          result = this.replaceText(processingText, options);
          break;
        case 'split':
          result = this.splitText(processingText, options);
          break;
        case 'truncate':
          result = this.truncateText(processingText, options);
          break;
        case 'count':
        case 'count_words': // Keep alias for backward compatibility/user workflow
          result = this.countText(processingText, text);
          break;
        case 'regex_match':
          result = this.matchText(processingText, options);
          break;
        default:
          return {
            success: false,
            error: `Unsupported text processing operation: ${operation}`
          };
      }

      logger.info(`Text processing completed: ${operation}`);
      
      return {
        success: true,
        data: result
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Text processing failed: ${errorMessage}`);
      
      return {
        success: false,
        error: errorMessage
      };
    }
  }

  validate(config: TextProcessConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.operation) {
      errors.push('Operation is required');
    }

    const validOperations = ['to_upper', 'to_lower', 'trim', 'replace', 'split', 'truncate', 'count', 'count_words', 'regex_match'];
    if (config.operation && !validOperations.includes(config.operation)) {
      errors.push(`Operation must be one of: ${validOperations.join(', ')}`);
    }

    // We allow text to be optional/undefined (treated as empty string) or require it?
    // User error was "Text input is required". Let's relax this for generic node to allow empty string processing.
    // But warn if missing?
    
    if (config.operation === 'replace' && !config.options?.search) {
      errors.push('Search pattern is required for replace operation');
    }

    if (config.operation === 'truncate' && !config.options?.length) {
      errors.push('Length is required for truncate operation');
    }

    if (config.operation === 'regex_match' && !config.options?.regex) {
      errors.push('Regex pattern is required for regex_match operation');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  private replaceText(text: string, options: any): string {
    const { search, replace = '', flags = 'g' } = options;
    if (!search) return text;

    try {
      // Try to create a regex from search
      const regex = new RegExp(search, flags);
      return text.replace(regex, replace);
    } catch {
      // If invalid regex, fall back to simple string replacement (global)
      return text.split(search).join(replace);
    }
  }

  private splitText(text: string, options: any): string[] {
    const { separator = ',' } = options;
    return text.split(separator).map(s => s.trim());
  }

  private truncateText(text: string, options: any): string {
    const { length, ellipsis = true } = options;
    const maxLen = Number(length);
    if (text.length <= maxLen) return text;
    return text.slice(0, maxLen) + (ellipsis ? '...' : '');
  }

  private countText(text: string, originalInput?: any): any {
    const words = text.trim().split(/\s+/).filter(w => w.length > 0);
    
    // Determine the "primary" count output
    // If input was array, count items. Otherwise count words.
    let outputCount = words.length;
    let itemCount = undefined;

    if (Array.isArray(originalInput)) {
      itemCount = originalInput.length;
      outputCount = itemCount;
    }

    return {
      characterCount: text.length,
      wordCount: words.length,
      lineCount: text.split('\n').length,
      itemCount,
      output: outputCount, // Validates {{count_users.output}}
      words: words 
    };
  }

  private matchText(text: string, options: any): any {
    const { regex, flags = 'g' } = options;
    try {
      const re = new RegExp(regex, flags);
      const matches = text.match(re);
      return {
        found: !!matches,
        count: matches ? matches.length : 0,
        matches: matches || []
      };
    } catch (error) {
      throw new Error(`Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

const _default: TextProcessNode = new TextProcessNode();
export default _default;

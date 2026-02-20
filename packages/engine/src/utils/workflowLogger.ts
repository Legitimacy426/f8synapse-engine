/**
 * User-friendly Workflow Logger
 *
 * Provides human-readable log messages for workflow execution
 * that are actually useful for debugging and understanding what's happening.
 */

import { logger, LogContext } from './logger';

export type WorkflowLogLevel = 'info' | 'success' | 'warn' | 'error';

export interface WorkflowLogEntry {
  level: WorkflowLogLevel;
  message: string;
  details?: string;
  nodeId?: string;
  nodeType?: string;
  timestamp: number;
  data?: Record<string, any>;
}

/**
 * Node type to human-readable name mapping
 */
const NODE_TYPE_NAMES: Record<string, string> = {
  'http_request': 'HTTP Request',
  'ai_completion': 'AI Completion',
  'langchain': 'LangChain',
  'data_transform': 'Data Transform',
  'conditional': 'Condition Check',
  'loop': 'Loop',
  'text_process': 'Text Processing',
  'template_render': 'Template Render',
  'wait': 'Wait/Delay',
  'assert': 'Assertion',
  'log': 'Log Output',
  'set': 'Set Variable',
  'end': 'End',
  'code': 'Code Execution',
  'switch': 'Switch',
  'parallel': 'Parallel Execution',
  'queue_publish': 'Queue Publish',
  'queue_consume': 'Queue Consume',
  'scrape': 'Web Scraper',
};

/**
 * Get human-readable name for a node type
 */
function getNodeTypeName(nodeType: string): string {
  return NODE_TYPE_NAMES[nodeType] || nodeType.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}

/**
 * Format a URL for display (truncate if too long)
 */
function formatUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname + (parsed.pathname.length > 30 ? parsed.pathname.slice(0, 30) + '...' : parsed.pathname);
  } catch {
    return url.length > 50 ? url.slice(0, 50) + '...' : url;
  }
}

/**
 * Format data for display (summarize large objects)
 */
function formatDataSummary(data: any): string {
  if (data === null || data === undefined) return 'null';
  if (typeof data === 'string') return data.length > 100 ? data.slice(0, 100) + '...' : data;
  if (typeof data === 'number' || typeof data === 'boolean') return String(data);
  if (Array.isArray(data)) return `Array with ${data.length} items`;
  if (typeof data === 'object') {
    const keys = Object.keys(data);
    return `Object with ${keys.length} keys: ${keys.slice(0, 3).join(', ')}${keys.length > 3 ? '...' : ''}`;
  }
  return String(data);
}

/**
 * User-friendly Workflow Logger class
 */
export class WorkflowLogger {
  private tenantId?: string;
  private executionId?: string;
  private workflowId?: string;
  private workflowName?: string;

  constructor(context?: {
    tenantId?: string;
    executionId?: string;
    workflowId?: string;
    workflowName?: string;
  }) {
    this.tenantId = context?.tenantId;
    this.executionId = context?.executionId;
    this.workflowId = context?.workflowId;
    this.workflowName = context?.workflowName;
  }

  private getBaseContext(): LogContext {
    return {
      tenantId: this.tenantId,
      executionId: this.executionId,
      workflowId: this.workflowId,
    };
  }

  /**
   * Log workflow start
   */
  workflowStarted(workflowName: string, inputCount: number = 0): void {
    this.workflowName = workflowName;
    const inputInfo = inputCount > 0 ? ` with ${inputCount} input(s)` : '';
    logger.info(`Workflow "${workflowName}" started${inputInfo}`, {
      ...this.getBaseContext(),
      workflowName,
      inputCount,
      userFriendly: true,
    });
  }

  /**
   * Log workflow completion
   */
  workflowCompleted(duration: number, nodeCount: number): void {
    const durationStr = duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(2)}s`;
    logger.info(`Workflow completed successfully in ${durationStr} (${nodeCount} nodes executed)`, {
      ...this.getBaseContext(),
      duration,
      nodeCount,
      userFriendly: true,
      level: 'success',
    });
  }

  /**
   * Log workflow completion with errors
   */
  workflowCompletedWithErrors(duration: number, nodeCount: number, errorCount: number): void {
    const durationStr = duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(2)}s`;
    logger.warn(`Workflow completed with ${errorCount} error(s) in ${durationStr} (${nodeCount} nodes)`, {
      ...this.getBaseContext(),
      duration,
      nodeCount,
      errorCount,
      userFriendly: true,
    });
  }

  /**
   * Log workflow failure
   */
  workflowFailed(error: string): void {
    logger.error(`Workflow failed: ${error}`, {
      ...this.getBaseContext(),
      userFriendly: true,
    });
  }

  /**
   * Log node execution start with context-aware message
   */
  nodeStarted(nodeId: string, nodeType: string, config?: Record<string, any>): void {
    const nodeName = getNodeTypeName(nodeType);
    let details = '';

    // Create context-specific details based on node type
    switch (nodeType) {
      case 'http_request':
        const method = config?.method || 'GET';
        const url = config?.url ? formatUrl(config.url) : 'unknown URL';
        details = ` - ${method} ${url}`;
        break;
      case 'ai_completion':
        const provider = config?.provider || 'AI';
        const model = config?.model || 'default model';
        details = ` - Using ${provider} (${model})`;
        break;
      case 'data_transform':
        details = config?.operation ? ` - ${config.operation}` : '';
        break;
      case 'conditional':
        details = ' - Evaluating condition';
        break;
      case 'loop':
        details = config?.items ? ` - Processing ${Array.isArray(config.items) ? config.items.length : 'items'}` : '';
        break;
      case 'set':
        const varName = config?.name || config?.variable;
        details = varName ? ` - Setting "${varName}"` : '';
        break;
      case 'template_render':
        details = ' - Rendering template';
        break;
      case 'code':
        details = ' - Executing custom code';
        break;
      case 'wait':
        const waitMs = config?.duration || config?.ms;
        details = waitMs ? ` - Waiting ${waitMs}ms` : '';
        break;
    }

    logger.info(`[${nodeId}] ${nodeName}${details}`, {
      ...this.getBaseContext(),
      nodeId,
      nodeType,
      userFriendly: true,
    });
  }

  /**
   * Log node success with result summary
   */
  nodeCompleted(nodeId: string, nodeType: string, result?: any, duration?: number): void {
    const nodeName = getNodeTypeName(nodeType);
    const durationStr = duration ? ` (${duration}ms)` : '';
    let resultSummary = '';

    // Create context-specific result summary
    if (result !== undefined && result !== null) {
      switch (nodeType) {
        case 'http_request':
          if (result.status) {
            resultSummary = ` - Status: ${result.status}`;
          }
          if (result.data) {
            resultSummary += ` | Response: ${formatDataSummary(result.data)}`;
          }
          break;
        case 'ai_completion':
          if (typeof result === 'string') {
            resultSummary = ` - ${result.slice(0, 80)}${result.length > 80 ? '...' : ''}`;
          } else if (result.content || result.text) {
            const text = result.content || result.text;
            resultSummary = ` - ${text.slice(0, 80)}${text.length > 80 ? '...' : ''}`;
          }
          break;
        case 'conditional':
          resultSummary = ` - Condition: ${result === true || result?.result === true ? 'TRUE' : 'FALSE'}`;
          break;
        case 'data_transform':
          resultSummary = ` - Output: ${formatDataSummary(result)}`;
          break;
        case 'set':
          resultSummary = ` - Value set: ${formatDataSummary(result)}`;
          break;
        default:
          if (result && typeof result === 'object') {
            resultSummary = ` - ${formatDataSummary(result)}`;
          } else if (result !== undefined) {
            resultSummary = ` - ${formatDataSummary(result)}`;
          }
      }
    }

    logger.info(`[${nodeId}] ${nodeName} completed${durationStr}${resultSummary}`, {
      ...this.getBaseContext(),
      nodeId,
      nodeType,
      duration,
      userFriendly: true,
      level: 'success',
    });
  }

  /**
   * Log node failure with helpful error message
   */
  nodeFailed(nodeId: string, nodeType: string, error: string, recoverable: boolean = false, suggestions?: string[]): void {
    const nodeName = getNodeTypeName(nodeType);
    const recoverableStr = recoverable ? ' (recoverable)' : '';

    logger.error(`[${nodeId}] ${nodeName} failed${recoverableStr}: ${error}`, {
      ...this.getBaseContext(),
      nodeId,
      nodeType,
      recoverable,
      suggestions,
      userFriendly: true,
    });

    // Log suggestions if available
    if (suggestions && suggestions.length > 0) {
      logger.info(`[${nodeId}] Suggestions: ${suggestions.join('; ')}`, {
        ...this.getBaseContext(),
        nodeId,
        userFriendly: true,
      });
    }
  }

  /**
   * Log node warning
   */
  nodeWarning(nodeId: string, nodeType: string, warning: string): void {
    const nodeName = getNodeTypeName(nodeType);
    logger.warn(`[${nodeId}] ${nodeName}: ${warning}`, {
      ...this.getBaseContext(),
      nodeId,
      nodeType,
      userFriendly: true,
    });
  }

  /**
   * Log variable update
   */
  variableSet(name: string, value: any): void {
    logger.info(`Variable "${name}" = ${formatDataSummary(value)}`, {
      ...this.getBaseContext(),
      variableName: name,
      userFriendly: true,
    });
  }

  /**
   * Log flow decision (conditional, switch, etc.)
   */
  flowDecision(nodeId: string, decision: string, nextNode?: string): void {
    const nextInfo = nextNode ? ` -> proceeding to "${nextNode}"` : '';
    logger.info(`[${nodeId}] Flow: ${decision}${nextInfo}`, {
      ...this.getBaseContext(),
      nodeId,
      decision,
      nextNode,
      userFriendly: true,
    });
  }

  /**
   * Log generic info message
   */
  info(message: string, data?: Record<string, any>): void {
    logger.info(message, {
      ...this.getBaseContext(),
      ...data,
      userFriendly: true,
    });
  }

  /**
   * Log generic warning message
   */
  warn(message: string, data?: Record<string, any>): void {
    logger.warn(message, {
      ...this.getBaseContext(),
      ...data,
      userFriendly: true,
    });
  }

  /**
   * Log generic error message
   */
  error(message: string, data?: Record<string, any>): void {
    logger.error(message, {
      ...this.getBaseContext(),
      ...data,
      userFriendly: true,
    });
  }
}

/**
 * Create a workflow logger instance
 */
export function createWorkflowLogger(context?: {
  tenantId?: string;
  executionId?: string;
  workflowId?: string;
  workflowName?: string;
}): WorkflowLogger {
  return new WorkflowLogger(context);
}

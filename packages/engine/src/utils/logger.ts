import { LogLevel, LogEntry } from '../types/common';
import { generateUUID } from './uuid';
import type { ILogSink } from '../engine/interfaces/ILogSink';

/**
 * Enhanced Logger with Correlation IDs and Structured Logging
 *
 * P2 Enhancement Features:
 * - Correlation IDs for request tracing
 * - Structured context with tenant, execution, and node information
 * - JSON formatting for better observability integration
 * - Performance metrics logging
 * - Error categorization and context preservation
 */

export interface LogContext {
  tenantId?: string;
  executionId?: string;
  nodeId?: string;
  correlationId?: string;
  workflowId?: string;
  duration?: number;
  [key: string]: any;
}

export interface StructuredLogEntry extends LogEntry {
  correlationId?: string;
  service: string;
  component?: string;
  operation?: string;
  version?: string;
  environment?: string;
}

export class Logger {
  private logSink?: ILogSink;
  private logLevel: LogLevel = 'info';
  private logs: StructuredLogEntry[] = [];
  private correlationIdStorage = new Map<string, string>();

  constructor(logSink?: ILogSink) {
    this.logSink = logSink;
  }

  setLogLevel(level: LogLevel): void {
    this.logLevel = level;
  }

  /**
   * Set correlation ID for the current execution context
   * This allows tracking of related log entries across the system
   */
  setCorrelationId(correlationId: string, executionContext?: string): void {
    const contextKey = executionContext || 'default';
    this.correlationIdStorage.set(contextKey, correlationId);
  }

  /**
   * Generate and set a new correlation ID
   */
  generateCorrelationId(executionContext?: string): string {
    const correlationId = generateUUID();
    this.setCorrelationId(correlationId, executionContext);
    return correlationId;
  }

  /**
   * Get current correlation ID for context
   */
  getCorrelationId(executionContext?: string): string | undefined {
    const contextKey = executionContext || 'default';
    return this.correlationIdStorage.get(contextKey);
  }

  /**
   * Clear correlation ID from context
   */
  clearCorrelationId(executionContext?: string): void {
    const contextKey = executionContext || 'default';
    this.correlationIdStorage.delete(contextKey);
  }

  private shouldLog(level: LogLevel): boolean {
    const levels: Record<LogLevel, number> = {
      debug: 0,
      info: 1,
      warn: 2,
      error: 3
    };
    return levels[level] >= levels[this.logLevel];
  }

  private formatStructuredLog(
    level: LogLevel,
    message: string,
    context?: LogContext
  ): StructuredLogEntry {
    const timestamp = Date.now();
    const correlationId = context?.correlationId ||
                         this.getCorrelationId(context?.executionId) ||
                         this.getCorrelationId();

    return {
      level,
      message,
      timestamp,
      correlationId,
      service: 'workflow-engine',
      component: this.determineComponent(context),
      operation: this.determineOperation(context),
      version: process.env.npm_package_version || '1.0.0',
      environment: process.env.NODE_ENV || 'development',
      context: this.sanitizeContext(context)
    };
  }

  private determineComponent(context?: LogContext): string {
    if (context?.nodeId) return 'node-execution';
    if (context?.workflowId) return 'workflow-orchestrator';
    if (context?.tenantId) return 'tenant-manager';
    return 'core';
  }

  private determineOperation(context?: LogContext): string {
    // Extract operation from context or message patterns
    if (context?.nodeId && context.executionId) return 'node-execute';
    if (context?.workflowId && context.executionId) return 'workflow-execute';
    return 'general';
  }

  private sanitizeContext(context?: LogContext): Record<string, any> {
    if (!context) return {};

    // Remove sensitive information and large objects
    const sanitized = { ...context };

    // Remove functions and circular references
    Object.keys(sanitized).forEach(key => {
      const value = sanitized[key];
      if (typeof value === 'function') {
        delete sanitized[key];
      } else if (typeof value === 'object' && value !== null) {
        try {
          JSON.stringify(value);
        } catch {
          sanitized[key] = '[Circular Reference]';
        }
      }
    });

    return sanitized;
  }

  private log(level: LogLevel, message: string, context?: LogContext): void {
    if (!this.shouldLog(level)) return;

    const logEntry = this.formatStructuredLog(level, message, context);
    this.logs.push(logEntry);

    // Console output with structured format
    this.outputToConsole(logEntry);

    // Delegate to injected sink if present (replaces direct Convex push)
    if (this.logSink) {
      this.logSink.write(logEntry.level, logEntry.message, logEntry.context);
    }
  }

  private outputToConsole(logEntry: StructuredLogEntry): void {
    const timestamp = new Date(logEntry.timestamp).toISOString();

    // Structured JSON output for production
    if (process.env.NODE_ENV === 'production') {
      console[logEntry.level](JSON.stringify(logEntry));
    } else {
      // Human-readable format for development
      const correlationPart = logEntry.correlationId ? ` [${logEntry.correlationId}]` : '';
      const contextPart = logEntry.context && Object.keys(logEntry.context).length > 0
        ? ` ${JSON.stringify(logEntry.context)}`
        : '';

      console[logEntry.level](
        `[${timestamp}] ${logEntry.level.toUpperCase()}${correlationPart}: ${logEntry.message}${contextPart}`
      );
    }
  }

  /**
   * Enhanced logging methods with structured context
   */
  debug(message: string, context?: LogContext): void {
    this.log('debug', message, context);
  }

  info(message: string, context?: LogContext): void {
    this.log('info', message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.log('warn', message, context);
  }

  error(message: string, context?: LogContext): void {
    this.log('error', message, context);
  }

  /**
   * Performance logging for measuring operation durations
   */
  performance(
    operation: string,
    duration: number,
    context?: Omit<LogContext, 'duration'>
  ): void {
    this.info(`Performance: ${operation}`, {
      ...context,
      duration,
      operation: 'performance-measure'
    });
  }

  /**
   * Structured error logging with enhanced context
   */
  errorWithContext(
    message: string,
    error: Error | unknown,
    context?: LogContext
  ): void {
    const errorContext: LogContext = {
      ...context,
      error: {
        name: error instanceof Error ? error.name : 'Unknown',
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        code: (error as any)?.code,
        statusCode: (error as any)?.statusCode
      }
    };

    this.error(message, errorContext);
  }

  /**
   * Workflow-specific logging methods
   */
  workflowEvent(
    event: string,
    context: {
      workflowId: string;
      executionId?: string;
      nodeId?: string;
      tenantId?: string;
      [key: string]: any;
    }
  ): void {
    this.info(`Workflow ${event}`, {
      ...context,
      component: 'workflow-orchestrator',
      operation: 'workflow-event'
    });
  }

  nodeEvent(
    event: string,
    context: {
      nodeId: string;
      nodeType?: string;
      executionId?: string;
      workflowId?: string;
      tenantId?: string;
      duration?: number;
      [key: string]: any;
    }
  ): void {
    this.info(`Node ${event}`, {
      ...context,
      component: 'node-execution',
      operation: 'node-event'
    });
  }

  /**
   * Get logs with optional filtering
   */
  getLogs(
    level?: LogLevel,
    correlationId?: string,
    component?: string
  ): StructuredLogEntry[] {
    let filtered = [...this.logs];

    if (level) {
      filtered = filtered.filter(log => log.level === level);
    }

    if (correlationId) {
      filtered = filtered.filter(log => log.correlationId === correlationId);
    }

    if (component) {
      filtered = filtered.filter(log => log.component === component);
    }

    return filtered;
  }

  /**
   * Get metrics from logs for observability
   */
  getMetrics(): {
    totalLogs: number;
    logsByLevel: Record<LogLevel, number>;
    errorRate: number;
    averageResponseTime: number;
    uniqueCorrelationIds: number;
  } {
    const totalLogs = this.logs.length;
    const logsByLevel: Record<LogLevel, number> = {
      debug: 0,
      info: 0,
      warn: 0,
      error: 0
    };

    const correlationIds = new Set<string>();
    const durations: number[] = [];

    this.logs.forEach(log => {
      logsByLevel[log.level]++;

      if (log.correlationId) {
        correlationIds.add(log.correlationId);
      }

      if (log.context?.duration && typeof log.context.duration === 'number') {
        durations.push(log.context.duration);
      }
    });

    const averageResponseTime = durations.length > 0
      ? durations.reduce((sum, d) => sum + d, 0) / durations.length
      : 0;

    return {
      totalLogs,
      logsByLevel,
      errorRate: totalLogs > 0 ? (logsByLevel.error / totalLogs) * 100 : 0,
      averageResponseTime,
      uniqueCorrelationIds: correlationIds.size
    };
  }

  clearLogs(): void {
    this.logs = [];
  }

  /**
   * Export logs in different formats for external systems
   */
  exportLogs(format: 'json' | 'csv' = 'json'): string {
    if (format === 'csv') {
      const headers = [
        'timestamp', 'level', 'message', 'correlationId',
        'service', 'component', 'operation', 'tenantId',
        'executionId', 'nodeId', 'duration'
      ];

      const rows = this.logs.map(log => [
        new Date(log.timestamp).toISOString(),
        log.level,
        log.message.replace(/"/g, '""'), // Escape quotes for CSV
        log.correlationId || '',
        log.service,
        log.component || '',
        log.operation || '',
        log.context?.tenantId || '',
        log.context?.executionId || '',
        log.context?.nodeId || '',
        log.context?.duration || ''
      ]);

      return [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    }

    // JSON format (default)
    return JSON.stringify(this.logs, null, 2);
  }
}

// Export singleton instance — no sink by default (console-only, safe for engine kernel)
export const logger: Logger = new Logger();

// Utility functions for correlation ID management
export const correlationId: {
  generate: () => string;
  set: (id: string, context?: string) => void;
  get: (context?: string) => string | undefined;
  clear: (context?: string) => void;
} = {
  generate: () => logger.generateCorrelationId(),
  set: (id: string, context?: string) => logger.setCorrelationId(id, context),
  get: (context?: string) => logger.getCorrelationId(context),
  clear: (context?: string) => logger.clearCorrelationId(context)
};

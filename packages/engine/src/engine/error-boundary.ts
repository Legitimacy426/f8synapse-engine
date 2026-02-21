/**
 * Error Boundary and Standardized Error Handling for Workflow Engine
 * 
 * Provides consistent error handling patterns across the workflow engine
 * with proper logging context and error classification.
 */

import { logger } from '../utils/logger';
import type { WorkflowExecution, UUID } from '../types';

// ============================================================================
// ERROR TYPES AND CLASSIFICATION
// ============================================================================

export enum ErrorSeverity {
  LOW = 'low',
  MEDIUM = 'medium', 
  HIGH = 'high',
  CRITICAL = 'critical'
}

export enum ErrorCategory {
  VALIDATION = 'validation',
  EXECUTION = 'execution',
  NETWORK = 'network',
  AUTHENTICATION = 'authentication',
  AUTHORIZATION = 'authorization',
  STORAGE = 'storage',
  TIMEOUT = 'timeout',
  RESOURCE = 'resource',
  SYSTEM = 'system',
  USER = 'user'
}

export interface ErrorContext {
  tenantId: string;
  userId?: string;
  executionId?: UUID;
  workflowId?: UUID;
  nodeId?: string;
  correlationId?: string;
  additionalData?: Record<string, any>;
  [key: string]: any; // Allow additional properties for dynamic context
}

export interface StandardError {
  code: string;
  message: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  context: ErrorContext;
  timestamp: number;
  stack?: string;
  cause?: Error;
  retryable: boolean;
  userFriendly: string;
}

export interface OperationResult<T> {
  success: boolean;
  data?: T;
  error?: StandardError;
}

// ============================================================================
// ERROR CLASSIFICATION
// ============================================================================

/**
 * Classifies errors based on their type and message
 */
export function classifyError(error: Error | unknown): { category: ErrorCategory; severity: ErrorSeverity; retryable: boolean } {
  if (!(error instanceof Error)) {
    return {
      category: ErrorCategory.SYSTEM,
      severity: ErrorSeverity.MEDIUM,
      retryable: false
    };
  }

  const message = error.message.toLowerCase();
  
  // Network errors
  if (message.includes('timeout') || message.includes('enotfound') || message.includes('econnreset')) {
    return {
      category: ErrorCategory.NETWORK,
      severity: ErrorSeverity.MEDIUM,
      retryable: true
    };
  }
  
  // Authentication/Authorization errors
  if (message.includes('unauthorized') || message.includes('authentication') || message.includes('invalid token')) {
    return {
      category: ErrorCategory.AUTHENTICATION,
      severity: ErrorSeverity.HIGH,
      retryable: false
    };
  }
  
  if (message.includes('forbidden') || message.includes('access denied')) {
    return {
      category: ErrorCategory.AUTHORIZATION,
      severity: ErrorSeverity.HIGH,
      retryable: false
    };
  }
  
  // Validation errors
  if (message.includes('validation') || message.includes('invalid') || message.includes('required')) {
    return {
      category: ErrorCategory.VALIDATION,
      severity: ErrorSeverity.LOW,
      retryable: false
    };
  }
  
  // Storage errors
  if (message.includes('storage') || message.includes('database') || message.includes('not found')) {
    return {
      category: ErrorCategory.STORAGE,
      severity: ErrorSeverity.MEDIUM,
      retryable: true
    };
  }
  
  // Resource errors
  if (message.includes('out of memory') || message.includes('resource') || message.includes('limit')) {
    return {
      category: ErrorCategory.RESOURCE,
      severity: ErrorSeverity.HIGH,
      retryable: true
    };
  }
  
  // Timeout errors
  if (message.includes('timeout')) {
    return {
      category: ErrorCategory.TIMEOUT,
      severity: ErrorSeverity.MEDIUM,
      retryable: true
    };
  }
  
  // Default classification
  return {
    category: ErrorCategory.EXECUTION,
    severity: ErrorSeverity.MEDIUM,
    retryable: false
  };
}

/**
 * Creates a user-friendly error message
 */
export function createUserFriendlyMessage(error: Error, category: ErrorCategory): string {
  const baseMessage = error.message;
  
  switch (category) {
    case ErrorCategory.NETWORK:
      return 'Network connection error. Please check your internet connection and try again.';
    case ErrorCategory.AUTHENTICATION:
      return 'Authentication failed. Please log in again.';
    case ErrorCategory.AUTHORIZATION:
      return 'You do not have permission to perform this action.';
    case ErrorCategory.VALIDATION:
      return `Invalid input: ${baseMessage}`;
    case ErrorCategory.STORAGE:
      return 'Data storage error. Please try again later.';
    case ErrorCategory.TIMEOUT:
      return 'Operation timed out. Please try again.';
    case ErrorCategory.RESOURCE:
      return 'System resources are temporarily unavailable. Please try again later.';
    default:
      return 'An unexpected error occurred. Please try again.';
  }
}

/**
 * Creates a standardized error object
 */
export function createStandardError(
  error: Error | unknown,
  context: ErrorContext,
  code?: string
): StandardError {
  const actualError = error instanceof Error ? error : new Error(String(error));
  const classification = classifyError(actualError);
  
  return {
    code: code || `${classification.category.toUpperCase()}_ERROR`,
    message: actualError.message,
    category: classification.category,
    severity: classification.severity,
    context,
    timestamp: Date.now(),
    stack: actualError.stack,
    cause: actualError,
    retryable: classification.retryable,
    userFriendly: createUserFriendlyMessage(actualError, classification.category)
  };
}

// ============================================================================
// ERROR BOUNDARY
// ============================================================================

export class ErrorBoundary {
  /**
   * Executes an operation with proper error handling and logging
   */
  static async execute<T>(
    operation: () => Promise<T>,
    context: ErrorContext,
    operationName: string = 'operation'
  ): Promise<OperationResult<T>> {
    const startTime = Date.now();
    
    try {
      logger.info(`Starting ${operationName}`, {
        ...context,
        operationName,
        startTime
      });
      
      const result = await operation();
      
      const duration = Date.now() - startTime;
      logger.info(`Completed ${operationName}`, {
        ...context,
        operationName,
        duration,
        success: true
      });
      
      return {
        success: true,
        data: result
      };
      
    } catch (error) {
      const duration = Date.now() - startTime;
      const standardError = createStandardError(error, context);
      
      // Log the error with appropriate level
      const logLevel = standardError.severity === ErrorSeverity.CRITICAL ? 'error' : 'warn';
      logger[logLevel](`Failed ${operationName}`, {
        ...context,
        operationName,
        duration,
        error: standardError.message,
        errorCode: standardError.code,
        errorCategory: standardError.category,
        errorSeverity: standardError.severity,
        retryable: standardError.retryable,
        stack: standardError.stack
      });
      
      return {
        success: false,
        error: standardError
      };
    }
  }
  
  /**
   * Executes an operation with retry logic for retryable errors
   */
  static async executeWithRetry<T>(
    operation: () => Promise<T>,
    context: ErrorContext,
    options: {
      operationName?: string;
      maxRetries?: number;
      retryDelayMs?: number;
      backoffMultiplier?: number;
    } = {}
  ): Promise<OperationResult<T>> {
    const {
      operationName = 'operation',
      maxRetries = 3,
      retryDelayMs = 1000,
      backoffMultiplier = 2
    } = options;
    
    let lastError: StandardError | undefined;
    let delay = retryDelayMs;
    
    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const result = await this.execute(
        operation,
        { ...context, attempt },
        `${operationName} (attempt ${attempt})`
      );
      
      if (result.success) {
        return result;
      }
      
      lastError = result.error!;
      
      // Don't retry if error is not retryable or we've exhausted retries
      if (!lastError.retryable || attempt > maxRetries) {
        break;
      }
      
      logger.info(`Retrying ${operationName}`, {
        ...context,
        operationName,
        attempt,
        nextAttempt: attempt + 1,
        delayMs: delay,
        errorCode: lastError.code
      });
      
      // Wait before retry
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= backoffMultiplier;
    }
    
    return {
      success: false,
      error: lastError!
    };
  }
  
  /**
   * Executes multiple operations in parallel with error handling
   */
  static async executeParallel<T>(
    operations: Array<{
      operation: () => Promise<T>;
      context: ErrorContext;
      operationName?: string;
    }>,
    options: {
      failFast?: boolean;
      timeout?: number;
    } = {}
  ): Promise<Array<OperationResult<T>>> {
    const { failFast = false, timeout = 30000 } = options;
    
    const promises = operations.map(async ({ operation, context, operationName = 'operation' }) => {
      const timeoutPromise = new Promise<OperationResult<T>>((_, reject) =>
        setTimeout(() => reject(new Error('Operation timeout')), timeout)
      );
      
      const operationPromise = this.execute(operation, context, operationName);
      
      try {
        return await Promise.race([operationPromise, timeoutPromise]);
      } catch (error) {
        return {
          success: false,
          error: createStandardError(error, context)
        };
      }
    });
    
    if (failFast) {
      // If any operation fails, stop all others
      try {
        const results = await Promise.all(promises);
        return results;
      } catch (error) {
        // This shouldn't happen since we catch errors in individual operations
        return operations.map(({ context }) => ({
          success: false,
          error: createStandardError(error, context)
        }));
      }
    } else {
      // Wait for all operations to complete (success or failure)
      return await Promise.allSettled(promises).then(results =>
        results.map(result => 
          result.status === 'fulfilled' 
            ? result.value 
            : {
                success: false,
                error: createStandardError(result.reason, { tenantId: 'unknown' })
              }
        )
      );
    }
  }
}

// ============================================================================
// WORKFLOW-SPECIFIC ERROR HANDLERS
// ============================================================================

/**
 * Handles workflow execution errors with proper state updates
 */
export async function handleWorkflowExecutionError(
  error: Error | unknown,
  execution: WorkflowExecution,
  context: ErrorContext
): Promise<WorkflowExecution> {
  const standardError = createStandardError(error, context);
  
  // Update execution status to failed
  const updatedExecution: WorkflowExecution = {
    ...execution,
    status: 'failed',
    error: standardError.message,
    completedAt: Date.now()
  };
  
  logger.error('Workflow execution failed', {
    ...context,
    executionId: execution.id,
    workflowId: execution.workflowId,
    error: standardError.message,
    errorCode: standardError.code,
    errorCategory: standardError.category,
    errorSeverity: standardError.severity
  });
  
  return updatedExecution;
}

/**
 * Handles node execution errors within a workflow
 */
export async function handleNodeExecutionError(
  error: Error | unknown,
  nodeId: string,
  execution: WorkflowExecution,
  context: ErrorContext
): Promise<{ shouldContinue: boolean; updatedExecution: WorkflowExecution }> {
  const standardError = createStandardError(error, { ...context, nodeId });
  
  // For now, just update the execution with error info
  // In the future, this could be extended to support error metadata
  const updatedExecution: WorkflowExecution = {
    ...execution,
    error: `Node ${nodeId}: ${standardError.message}`
  };
  
  // Determine if workflow should continue based on error severity
  const shouldContinue = standardError.severity !== ErrorSeverity.CRITICAL && 
                        standardError.retryable;
  
  logger.warn('Node execution failed', {
    ...context,
    nodeId,
    executionId: execution.id,
    error: standardError.message,
    errorCode: standardError.code,
    shouldContinue
  });
  
  return { shouldContinue, updatedExecution };
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Wraps a function with error boundary
 */
export function withErrorBoundary<T extends any[], R>(
  fn: (...args: T) => Promise<R>,
  context: ErrorContext,
  operationName?: string
) {
  return async (...args: T): Promise<OperationResult<R>> => {
    return ErrorBoundary.execute(() => fn(...args), context, operationName);
  };
}

/**
 * Creates a context for error tracking
 */
export function createErrorContext(
  tenantId: string,
  options: {
    userId?: string;
    executionId?: UUID;
    workflowId?: UUID;
    nodeId?: string;
    correlationId?: string;
    additionalData?: Record<string, any>;
  } = {}
): ErrorContext {
  return {
    tenantId,
    ...options,
    correlationId: options.correlationId || `${Date.now()}-${crypto.randomUUID().replace(/-/g, '').substring(0, 9)}`
  };
}

/**
 * Checks if an error is retryable
 */
export function isRetryableError(error: StandardError): boolean {
  return error.retryable && 
         error.severity !== ErrorSeverity.CRITICAL &&
         error.category !== ErrorCategory.VALIDATION &&
         error.category !== ErrorCategory.AUTHORIZATION;
}

/**
 * Gets error metrics for monitoring
 */
export function getErrorMetrics(error: StandardError): Record<string, string | number> {
  return {
    error_code: error.code,
    error_category: error.category,
    error_severity: error.severity,
    retryable: error.retryable ? 1 : 0,
    tenant_id: error.context.tenantId,
    timestamp: error.timestamp
  };
}

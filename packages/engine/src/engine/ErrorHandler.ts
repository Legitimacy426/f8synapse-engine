import { WorkflowError, ErrorCategory } from '../types/resilience';
import { logger } from '../utils/logger';

/**
 * Enhanced Error Handler for AI-Native Workflow Engine
 * 
 * Provides intelligent error categorization and recovery suggestions
 * for AI workflows. Designed to help AI systems understand and
 * potentially recover from various failure modes.
 * 
 * Key features aligned with VISION.md:
 * - AI-Optimized: Rich error context for AI analysis and recovery
 * - Deterministic: Consistent error categorization and handling
 * - Service Agnostic: Works across different node types and services
 * - Composable: Integrates with retry and circuit breaker patterns
 */
export class ErrorHandler {
  private static readonly HTTP_STATUS_CATEGORIES: Record<number, ErrorCategory> = {
    // Client errors - typically permanent
    400: ErrorCategory.PERMANENT, // Bad Request
    401: ErrorCategory.AUTH,      // Unauthorized
    403: ErrorCategory.AUTH,      // Forbidden
    404: ErrorCategory.PERMANENT, // Not Found
    405: ErrorCategory.PERMANENT, // Method Not Allowed
    406: ErrorCategory.PERMANENT, // Not Acceptable
    409: ErrorCategory.PERMANENT, // Conflict
    410: ErrorCategory.PERMANENT, // Gone
    422: ErrorCategory.PERMANENT, // Unprocessable Entity

    // Client errors - potentially retryable
    408: ErrorCategory.TRANSIENT, // Request Timeout
    429: ErrorCategory.RESOURCE,  // Too Many Requests

    // Server errors - typically retryable
    500: ErrorCategory.TRANSIENT, // Internal Server Error
    502: ErrorCategory.TRANSIENT, // Bad Gateway
    503: ErrorCategory.RESOURCE,  // Service Unavailable
    504: ErrorCategory.TRANSIENT, // Gateway Timeout
    507: ErrorCategory.RESOURCE   // Insufficient Storage
  };

  private static readonly ERROR_PATTERNS: Array<{
    pattern: RegExp;
    category: ErrorCategory;
    description: string;
  }> = [
      // Network errors
      { pattern: /ECONNREFUSED|ENOTFOUND|ENETUNREACH/i, category: ErrorCategory.TRANSIENT, description: 'Network connectivity issue' },
      { pattern: /timeout/i, category: ErrorCategory.TRANSIENT, description: 'Operation timeout' },
      { pattern: /connection reset|socket hang up/i, category: ErrorCategory.TRANSIENT, description: 'Connection interrupted' },

      // Authentication errors
      { pattern: /unauthorized|authentication|invalid.*token|api.*key/i, category: ErrorCategory.AUTH, description: 'Authentication failure' },
      { pattern: /forbidden|access.*denied|permission/i, category: ErrorCategory.AUTH, description: 'Authorization failure' },

      // Resource errors
      { pattern: /rate.*limit|quota.*exceeded|throttle/i, category: ErrorCategory.RESOURCE, description: 'Rate limiting or quota exceeded' },
      { pattern: /insufficient.*funds|credit.*limit|usage.*limit/i, category: ErrorCategory.RESOURCE, description: 'Resource limits exceeded' },
      { pattern: /out.*of.*memory|memory.*limit|disk.*full/i, category: ErrorCategory.RESOURCE, description: 'Resource exhaustion' },

      // Validation errors
      { pattern: /invalid.*input|malformed|parse.*error|syntax.*error/i, category: ErrorCategory.PERMANENT, description: 'Input validation failure' },
      { pattern: /required.*field|missing.*parameter|invalid.*format/i, category: ErrorCategory.PERMANENT, description: 'Invalid request format' },

      // AI service specific errors
      { pattern: /content.*policy|safety.*filter|harmful.*content/i, category: ErrorCategory.PERMANENT, description: 'Content policy violation' },
      { pattern: /model.*not.*found|unsupported.*model/i, category: ErrorCategory.PERMANENT, description: 'Model configuration error' },
      { pattern: /context.*length|token.*limit|prompt.*too.*long/i, category: ErrorCategory.PERMANENT, description: 'Input size exceeded limits' }
    ];

  /**
   * Categorizes an error for intelligent retry decisions
   * 
   * @param error - The error to categorize
   * @param nodeType - Type of node that generated the error
   * @param httpStatusCode - HTTP status code if applicable
   * @returns Error category for retry logic
   */
  static categorizeError(
    error: any,
    _nodeType?: string,
    httpStatusCode?: number
  ): ErrorCategory {
    // Check HTTP status code first
    if (httpStatusCode && this.HTTP_STATUS_CATEGORIES[httpStatusCode]) {
      return this.HTTP_STATUS_CATEGORIES[httpStatusCode];
    }

    // Check error message patterns
    const errorMessage = error?.message || String(error);
    for (const { pattern, category } of this.ERROR_PATTERNS) {
      if (pattern.test(errorMessage)) {
        return category;
      }
    }

    // Default to unknown for unrecognized errors
    return ErrorCategory.UNKNOWN;
  }

  /**
   * Creates an enhanced WorkflowError with rich context
   * 
   * @param error - Original error
   * @param nodeId - ID of the node where error occurred
   * @param nodeType - Type of the node
   * @param retryAttempt - Current retry attempt number
   * @param context - Additional context for AI analysis
   * @returns Enhanced WorkflowError with categorization
   */
  static createWorkflowError(
    error: any,
    nodeId: string,
    nodeType: string,
    retryAttempt?: number,
    context?: Record<string, any>
  ): WorkflowError {
    const errorMessage = error?.message || String(error);
    const httpStatusCode = error?.status || error?.statusCode || error?.code;
    const category = this.categorizeError(error, nodeType, httpStatusCode);

    const workflowError: WorkflowError = {
      message: errorMessage,
      category,
      code: httpStatusCode,
      nodeId,
      nodeType,
      timestamp: Date.now(),
      retryAttempt,
      context: {
        ...this.sanitizeContext(context),
        originalErrorType: error?.constructor?.name,
        httpStatusCode
      },
      stack: error?.stack,
      recoverable: this.isRecoverable(category)
    };

    logger.error(`Workflow error created`, {
      nodeId,
      nodeType,
      category,
      recoverable: workflowError.recoverable,
      retryAttempt,
      errorMessage
    });

    return workflowError;
  }

  /**
   * Determines if an error category is recoverable through retries
   * 
   * @param category - Error category
   * @returns True if error might be recoverable
   */
  static isRecoverable(category: ErrorCategory): boolean {
    switch (category) {
      case ErrorCategory.TRANSIENT:
      case ErrorCategory.RESOURCE:
        return true;
      case ErrorCategory.AUTH:
      case ErrorCategory.PERMANENT:
        return false;
      case ErrorCategory.UNKNOWN:
        return true; // Conservative approach for unknown errors
      default:
        return false;
    }
  }

  /**
   * Determines if an error should trigger a retry based on error details
   * 
   * @param error - The error to evaluate
   * @param retryableErrors - Array of error patterns that should be retried
   * @param retryableStatusCodes - Array of HTTP status codes that should be retried
   * @returns True if error should be retried
   */
  static shouldRetry(
    error: any,
    retryableErrors?: string[],
    retryableStatusCodes?: number[]
  ): boolean {
    const category = this.categorizeError(error);

    // Don't retry permanent errors
    if (category === ErrorCategory.PERMANENT) {
      return false;
    }

    // Don't retry auth errors (they're unlikely to resolve automatically)
    if (category === ErrorCategory.AUTH) {
      return false;
    }

    // Check specific retryable status codes
    const statusCode = error?.status || error?.statusCode || error?.code;
    if (retryableStatusCodes && typeof statusCode === 'number') {
      return retryableStatusCodes.includes(statusCode);
    }

    // Check specific retryable error patterns
    if (retryableErrors) {
      const errorMessage = error?.message || String(error);
      return retryableErrors.some(pattern => {
        try {
          const regex = new RegExp(pattern, 'i');
          return regex.test(errorMessage);
        } catch {
          return errorMessage.toLowerCase().includes(pattern.toLowerCase());
        }
      });
    }

    // Default: retry transient and resource errors
    return category === ErrorCategory.TRANSIENT || category === ErrorCategory.RESOURCE;
  }

  /**
   * Calculates retry delay with exponential backoff and jitter
   * 
   * @param attempt - Current attempt number (0-based)
   * @param baseDelay - Base delay in milliseconds
   * @param backoffMultiplier - Multiplier for exponential backoff
   * @param maxDelay - Maximum delay in milliseconds
   * @param jitter - Jitter factor (0-1) to randomize delay
   * @returns Calculated delay in milliseconds
   */
  static calculateRetryDelay(
    attempt: number,
    baseDelay: number,
    backoffMultiplier: number = 2,
    maxDelay: number = 30000,
    jitter: number = 0
  ): number {
    // Calculate exponential backoff
    const exponentialDelay = baseDelay * Math.pow(backoffMultiplier, attempt);

    // Apply maximum delay limit
    const cappedDelay = Math.min(exponentialDelay, maxDelay);

    // Apply jitter if specified
    if (jitter > 0) {
      const jitterRange = cappedDelay * jitter;
      // eslint-disable-next-line no-restricted-syntax -- Math.random is acceptable for jitter (not ID generation)
      const randomJitter = (Math.random() - 0.5) * 2 * jitterRange;
      return Math.max(0, cappedDelay + randomJitter);
    }

    return cappedDelay;
  }

  /**
   * Generates recovery suggestions for AI systems
   * 
   * @param error - The WorkflowError to analyze
   * @returns Array of suggested recovery actions
   */
  static getRecoverySuggestions(error: WorkflowError): string[] {
    const suggestions: string[] = [];

    switch (error.category) {
      case ErrorCategory.TRANSIENT:
        suggestions.push('Retry the operation after a short delay');
        suggestions.push('Check network connectivity');
        if (error.message.includes('timeout')) {
          suggestions.push('Increase timeout duration for this node type');
        }
        break;

      case ErrorCategory.RESOURCE:
        suggestions.push('Implement exponential backoff with longer delays');
        suggestions.push('Check API quota and rate limits');
        if (error.message.includes('rate limit')) {
          suggestions.push('Reduce request frequency or implement request batching');
        }
        break;

      case ErrorCategory.AUTH:
        suggestions.push('Verify API credentials and permissions');
        suggestions.push('Check if authentication tokens have expired');
        suggestions.push('Review access policies for the required resources');
        break;

      case ErrorCategory.PERMANENT:
        suggestions.push('Review input data format and validation rules');
        suggestions.push('Check API documentation for required parameters');
        if (error.nodeType === 'ai_completion') {
          suggestions.push('Review prompt length and content policy compliance');
        }
        break;

      case ErrorCategory.UNKNOWN:
        suggestions.push('Enable detailed error reporting for better diagnosis');
        suggestions.push('Review logs for additional context');
        suggestions.push('Consider implementing circuit breaker pattern');
        break;
    }

    return suggestions;
  }

  /**
   * Sanitizes context object to remove circular references
   * 
   * @param context - Context object to sanitize
   * @returns Sanitized context object
   */
  private static sanitizeContext(context?: Record<string, any>): Record<string, any> | undefined {
    if (!context) return undefined;

    try {
      return JSON.parse(JSON.stringify(context));
    } catch {
      // If JSON.stringify fails (circular ref), try a shallow copy with limited depth or just return a safe subset
      const safeContext: Record<string, any> = {};
      for (const [key, value] of Object.entries(context)) {
        if (typeof value !== 'object' || value === null) {
          safeContext[key] = value;
        } else {
          // For objects, just include a placeholder or shallow copy if simple
          safeContext[key] = '[Complex Object]';
        }
      }
      return safeContext;
    }
  }
}

/**
 * Timeout utility for AI workflow nodes
 * 
 * Provides graceful timeout handling with optional cleanup
 * for long-running AI operations like model completions
 */
export class TimeoutHandler {
  /**
   * Executes an operation with timeout protection
   * 
   * @param operation - The operation to execute
   * @param timeoutMs - Timeout in milliseconds
   * @param cleanupFn - Optional cleanup function called on timeout
   * @returns Promise that resolves with operation result or rejects on timeout
   */
  static async executeWithTimeout<T>(
    operation: () => Promise<T>,
    timeoutMs: number,
    cleanupFn?: () => Promise<void> | void
  ): Promise<T> {
    let timeoutHandle: NodeJS.Timeout | undefined;
    let cleanupExecuted = false;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(async () => {
        if (cleanupFn && !cleanupExecuted) {
          cleanupExecuted = true;
          try {
            await cleanupFn();
          } catch (cleanupError) {
            logger.warn('Cleanup function failed during timeout', {
              error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
            });
          }
        }
        reject(new Error(`Operation timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      const result = await Promise.race([operation(), timeoutPromise]);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      return result;
    } catch (error) {
      if (timeoutHandle) clearTimeout(timeoutHandle);

      // Execute cleanup on any error if not already executed
      if (cleanupFn && !cleanupExecuted) {
        cleanupExecuted = true;
        try {
          await cleanupFn();
        } catch (cleanupError) {
          logger.warn('Cleanup function failed during error handling', {
            originalError: error instanceof Error ? error.message : String(error),
            cleanupError: cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
          });
        }
      }

      throw error;
    }
  }

  /**
   * Creates a timeout promise that rejects after specified delay
   * 
   * @param timeoutMs - Timeout in milliseconds
   * @param message - Custom timeout message
   * @returns Promise that rejects with timeout error
   */
  static createTimeout(timeoutMs: number, message?: string): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(message || `Operation timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
  }
}

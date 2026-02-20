/**
 * Resilience Types for AI-Native Workflow Engine
 * 
 * These types define resilience patterns that are:
 * - Service agnostic: Work with any node type or external service
 * - AI-optimized: Designed for dynamic, AI-generated workflows
 * - Composable: Can be combined and configured independently
 * - Deterministic: Failure modes are explainable and predictable
 */

/**
 * Retry policy configuration for transient failure handling
 * 
 * Optimized for AI workflows where temporary failures are common
 * (network issues, API rate limits, temporary service unavailability)
 */
export interface RetryPolicy {
  /** Maximum number of retry attempts (0 = no retries) */
  maxRetries: number;

  /** Initial retry delay in milliseconds */
  retryDelay: number;

  /** Multiplier for exponential backoff (1.0 = constant delay) */
  backoffMultiplier?: number;

  /** Maximum delay between retries in milliseconds */
  maxDelay?: number;

  /** Error patterns that should trigger retries (regex patterns) */
  retryableErrors?: string[];

  /** HTTP status codes that should trigger retries */
  retryableStatusCodes?: number[];

  /** Jitter factor to randomize delays (0-1, reduces thundering herd) */
  jitter?: number;
}

/**
 * Timeout configuration for node execution
 * 
 * Essential for AI workflows to prevent indefinite hanging
 * on external service calls or AI model completions
 */
export interface TimeoutPolicy {
  /** Execution timeout in milliseconds */
  executionTimeout: number;

  /** Whether to allow graceful cleanup on timeout */
  gracefulShutdown?: boolean;

  /** Cleanup timeout in milliseconds */
  cleanupTimeout?: number;
}

/**
 * Circuit breaker configuration for external service protection
 * 
 * Prevents cascading failures in AI workflows that depend on
 * multiple external services (APIs, databases, AI models)
 */
export interface CircuitBreakerPolicy {
  /** Number of failures before opening the circuit */
  failureThreshold: number;

  /** Time window to evaluate failures (in milliseconds) */
  evaluationWindow: number;

  /** Time before attempting recovery (in milliseconds) */
  recoveryTimeout: number;

  /** Minimum number of calls before evaluation starts */
  minimumCalls?: number;

  /** Success rate threshold for closing circuit (0-1) */
  successThreshold?: number;
}

/**
 * Error categorization for intelligent retry decisions
 * 
 * Helps AI workflows make smart decisions about which
 * errors are worth retrying vs. failing fast
 */
export enum ErrorCategory {
  /** Transient errors that are likely to resolve (network, rate limits) */
  TRANSIENT = 'transient',

  /** Configuration or input errors that won't resolve with retries */
  PERMANENT = 'permanent',

  /** Resource exhaustion that might resolve after delay */
  RESOURCE = 'resource',

  /** Authentication/authorization issues */
  AUTH = 'auth',

  /** Unknown errors that should be treated cautiously */
  UNKNOWN = 'unknown'
}

/**
 * Enhanced error information for AI workflow analysis
 * 
 * Provides rich context for AI systems to understand
 * and potentially recover from failures
 */
export interface WorkflowError {
  /** Original error message */
  message: string;

  /** Error category for retry decision making */
  category: ErrorCategory;

  /** Error code (HTTP status, API error code, etc.) */
  code?: string | number;

  /** Node ID where error occurred */
  nodeId: string;

  /** Node type that generated the error */
  nodeType: string;

  /** Timestamp when error occurred */
  timestamp: number;

  /** Current retry attempt number */
  retryAttempt?: number;

  /** Additional context for AI analysis */
  context?: Record<string, any>;

  /** Stack trace for debugging */
  stack?: string;

  /** Whether this error is recoverable */
  recoverable: boolean;
}

/**
 * Circuit breaker state information
 */
export enum CircuitState {
  CLOSED = 'closed',     // Normal operation
  OPEN = 'open',         // Circuit is open, failing fast
  HALF_OPEN = 'half_open' // Testing if service has recovered
}

/**
 * Circuit breaker statistics for monitoring
 */
export interface CircuitBreakerStats {
  state: CircuitState;
  failureCount: number;
  successCount: number;
  lastFailureTime?: number;
  lastSuccessTime?: number;
  nextRetryTime?: number;
}

/**
 * Resilience configuration that can be applied to any node
 * 
 * This is the main interface for configuring resilience
 * patterns in AI-native workflows
 */
export interface ResilienceConfig {
  /** Retry policy for transient failures */
  retry?: RetryPolicy;

  /** Timeout configuration */
  timeout?: TimeoutPolicy;

  /** Circuit breaker for external services */
  circuitBreaker?: CircuitBreakerPolicy;

  /** Whether to enable detailed error context */
  enhancedErrorReporting?: boolean;
}

/**
 * Execution attempt information for tracking
 */
export interface ExecutionAttempt {
  attemptNumber: number;
  startTime: number;
  endTime?: number;
  success: boolean;
  error?: WorkflowError;
  duration?: number;
}

/**
 * Default resilience configurations for common scenarios
 */
export const DEFAULT_RESILIENCE_CONFIGS = {
  /** Fast-fail configuration for validation nodes */
  VALIDATION: {
    timeout: { executionTimeout: 5000 },
    retry: { maxRetries: 0, retryDelay: 0 }
  } as ResilienceConfig,

  /** Standard configuration for HTTP requests */
  HTTP_REQUEST: {
    timeout: { executionTimeout: 30000 },
    retry: {
      maxRetries: 3,
      retryDelay: 1000,
      backoffMultiplier: 2,
      maxDelay: 10000,
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
      jitter: 0.1
    },
    circuitBreaker: {
      failureThreshold: 5,
      evaluationWindow: 60000,
      recoveryTimeout: 30000
    }
  } as ResilienceConfig,

  /** Configuration optimized for AI API calls */
  AI_COMPLETION: {
    timeout: { executionTimeout: 120000 }, // AI calls can take longer
    retry: {
      maxRetries: 3,
      retryDelay: 2000,
      backoffMultiplier: 1.5,
      maxDelay: 30000,
      retryableStatusCodes: [408, 429, 500, 502, 503, 504],
      jitter: 0.2
    },
    circuitBreaker: {
      failureThreshold: 3,
      evaluationWindow: 120000,
      recoveryTimeout: 60000
    }
  } as ResilienceConfig,

  /** Lightweight configuration for utility nodes */
  UTILITY: {
    timeout: { executionTimeout: 10000 },
    retry: { maxRetries: 1, retryDelay: 500 }
  } as ResilienceConfig
} as const;

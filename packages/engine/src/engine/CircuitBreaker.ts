import { CircuitBreakerPolicy, CircuitState, CircuitBreakerStats } from '../types/resilience';
import { logger } from '../utils/logger';

/**
 * Circuit Breaker Implementation for AI-Native Workflow Engine
 * 
 * Provides intelligent failure protection for external services in AI workflows.
 * Designed to be service-agnostic and composable across different node types.
 * 
 * Key features aligned with VISION.md:
 * - Service Agnostic: Works with any external service (HTTP, AI APIs, databases)
 * - Deterministic: Clear state transitions and failure thresholds
 * - AI-Optimized: Prevents cascading failures in complex AI workflow chains
 * - Composable: Can be used independently or combined with retry mechanisms
 * 
 * @example
 * ```typescript
 * const breaker = new CircuitBreaker('openai-api', policy);
 * const result = await breaker.execute(async () => {
 *   return await callOpenAIAPI(prompt);
 * });
 * ```
 */
export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime?: number;
  private lastSuccessTime?: number;
  private nextRetryTime?: number;
  
  constructor(
    private readonly name: string,
    private readonly policy: CircuitBreakerPolicy
  ) {
    logger.debug(`Circuit breaker initialized: ${name}`, { policy });
  }

  /**
   * Executes a function with circuit breaker protection
   * 
   * @param operation - The operation to execute (typically an async service call)
   * @returns Promise with the operation result
   * @throws Error if circuit is open or operation fails
   */
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    // Check if circuit should transition states
    this.updateState();
    
    // Fail fast if circuit is open
    if (this.state === CircuitState.OPEN) {
      const error = new Error(`Circuit breaker is OPEN for service: ${this.name}. Next retry at: ${new Date(this.nextRetryTime!)}`);
      logger.warn(`Circuit breaker blocked call`, { 
        service: this.name, 
        state: this.state,
        nextRetryTime: this.nextRetryTime 
      });
      throw error;
    }

    const startTime = Date.now();
    
    try {
      const result = await operation();
      this.onSuccess();
      
      logger.debug(`Circuit breaker success`, { 
        service: this.name, 
        state: this.state,
        duration: Date.now() - startTime
      });
      
      return result;
    } catch (error) {
      this.onFailure(error);
      
      logger.warn(`Circuit breaker failure`, { 
        service: this.name, 
        state: this.state,
        error: error instanceof Error ? error.message : String(error),
        duration: Date.now() - startTime
      });
      
      throw error;
    }
  }

  /**
   * Gets current circuit breaker statistics
   * 
   * @returns Current statistics for monitoring and debugging
   */
  getStats(): CircuitBreakerStats {
    return {
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      lastFailureTime: this.lastFailureTime,
      lastSuccessTime: this.lastSuccessTime,
      nextRetryTime: this.nextRetryTime
    };
  }

  /**
   * Manually resets the circuit breaker to CLOSED state
   * 
   * Useful for administrative recovery or testing scenarios
   */
  reset(): void {
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = undefined;
    this.lastSuccessTime = undefined;
    this.nextRetryTime = undefined;
    
    logger.info(`Circuit breaker manually reset`, { service: this.name });
  }

  /**
   * Handles successful operation execution
   * 
   * @private
   */
  private onSuccess(): void {
    this.successCount++;
    this.lastSuccessTime = Date.now();
    
    // If we're in HALF_OPEN and got a success, close the circuit
    if (this.state === CircuitState.HALF_OPEN) {
      this.state = CircuitState.CLOSED;
      this.failureCount = 0; // Reset failure count on recovery
      logger.info(`Circuit breaker recovered to CLOSED`, { 
        service: this.name,
        successCount: this.successCount 
      });
    }
  }

  /**
   * Handles failed operation execution
   * 
   * @param error - The error that occurred
   * @private
   */
  private onFailure(_error: any): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    
    // Only count failures within the evaluation window
    const windowStart = Date.now() - this.policy.evaluationWindow;
    
    // Check if we should open the circuit
    if (this.state === CircuitState.CLOSED || this.state === CircuitState.HALF_OPEN) {
      const shouldOpen = this.shouldOpenCircuit(windowStart);
      
      if (shouldOpen) {
        this.state = CircuitState.OPEN;
        this.nextRetryTime = Date.now() + this.policy.recoveryTimeout;
        
        logger.warn(`Circuit breaker opened due to failures`, {
          service: this.name,
          failureCount: this.failureCount,
          threshold: this.policy.failureThreshold,
          nextRetryTime: this.nextRetryTime
        });
      }
    }
  }

  /**
   * Determines if the circuit should be opened based on failure rate
   * 
   * @param windowStart - Start of the evaluation window
   * @returns True if circuit should be opened
   * @private
   */
  private shouldOpenCircuit(_windowStart: number): boolean {
    // Need minimum calls before we can evaluate
    const totalCalls = this.successCount + this.failureCount;
    if (totalCalls < (this.policy.minimumCalls || 0)) {
      return false;
    }
    
    // Simple failure count threshold
    if (this.failureCount >= this.policy.failureThreshold) {
      return true;
    }
    
    // Optional: Success rate threshold
    if (this.policy.successThreshold !== undefined && totalCalls > 0) {
      const successRate = this.successCount / totalCalls;
      return successRate < this.policy.successThreshold;
    }
    
    return false;
  }

  /**
   * Updates circuit state based on time and recovery policies
   * 
   * @private
   */
  private updateState(): void {
    const now = Date.now();
    
    // If circuit is open and recovery timeout has passed, try half-open
    if (this.state === CircuitState.OPEN && this.nextRetryTime && now >= this.nextRetryTime) {
      this.state = CircuitState.HALF_OPEN;
      this.nextRetryTime = undefined;
      
      logger.info(`Circuit breaker transitioned to HALF_OPEN`, { 
        service: this.name 
      });
    }
  }
}

/**
 * Circuit Breaker Registry for managing multiple service breakers
 * 
 * Enables service-agnostic circuit breaking across an entire AI workflow.
 * Automatically creates and manages circuit breakers for different services.
 */
export class CircuitBreakerRegistry {
  private breakers = new Map<string, CircuitBreaker>();
  private defaultPolicy: CircuitBreakerPolicy;

  constructor(defaultPolicy?: CircuitBreakerPolicy) {
    this.defaultPolicy = defaultPolicy || {
      failureThreshold: 5,
      evaluationWindow: 60000,
      recoveryTimeout: 30000,
      minimumCalls: 3
    };
  }

  /**
   * Gets or creates a circuit breaker for a service
   * 
   * @param serviceName - Unique identifier for the service
   * @param policy - Optional specific policy for this service
   * @returns Circuit breaker instance
   */
  getBreaker(serviceName: string, policy?: CircuitBreakerPolicy): CircuitBreaker {
    if (!this.breakers.has(serviceName)) {
      const breakerPolicy = policy || this.defaultPolicy;
      this.breakers.set(serviceName, new CircuitBreaker(serviceName, breakerPolicy));
      
      logger.debug(`Created circuit breaker for service: ${serviceName}`, { policy: breakerPolicy });
    }
    
    return this.breakers.get(serviceName)!;
  }

  /**
   * Executes an operation with circuit breaker protection
   * 
   * @param serviceName - Service identifier
   * @param operation - Operation to execute
   * @param policy - Optional service-specific policy
   * @returns Promise with operation result
   */
  async execute<T>(
    serviceName: string, 
    operation: () => Promise<T>,
    policy?: CircuitBreakerPolicy
  ): Promise<T> {
    const breaker = this.getBreaker(serviceName, policy);
    return breaker.execute(operation);
  }

  /**
   * Gets statistics for all circuit breakers
   * 
   * @returns Map of service names to their statistics
   */
  getAllStats(): Map<string, CircuitBreakerStats> {
    const stats = new Map<string, CircuitBreakerStats>();
    
    for (const [serviceName, breaker] of this.breakers) {
      stats.set(serviceName, breaker.getStats());
    }
    
    return stats;
  }

  /**
   * Resets all circuit breakers
   */
  resetAll(): void {
    for (const breaker of this.breakers.values()) {
      breaker.reset();
    }
    
    logger.info(`All circuit breakers reset`, { count: this.breakers.size });
  }

  /**
   * Removes a circuit breaker for a service
   * 
   * @param serviceName - Service to remove breaker for
   */
  removeBreaker(serviceName: string): void {
    this.breakers.delete(serviceName);
    logger.debug(`Circuit breaker removed for service: ${serviceName}`);
  }
}

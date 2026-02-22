import { WorkflowDefinition, WorkflowExecution, NodeContext, NodeResult, NodeError } from '../types/node';
import { ResilienceConfig, ExecutionAttempt, DEFAULT_RESILIENCE_CONFIGS } from '../types/resilience';
import { TenantContext } from './types';
import { logger } from '../utils/logger';
import { createWorkflowLogger, WorkflowLogger } from '../utils/workflowLogger';
import { NodeRegistry } from './NodeRegistry';
import { CircuitBreakerRegistry } from './CircuitBreaker';
import { ErrorHandler, TimeoutHandler } from './ErrorHandler';
import { VariableResolver } from '../utils/VariableResolver';

/**
 * Hooks invoked around each node execution.
 * Enables checkpoint creation and state persistence without monkey-patching.
 */
export interface ExecutionHooks {
  beforeNode?: (workflow: WorkflowDefinition, execution: WorkflowExecution, nodeId: string) => Promise<void>;
  afterNode?: (workflow: WorkflowDefinition, execution: WorkflowExecution, nodeId: string) => Promise<void>;
}

/**
 * ExecutionOrchestrator - AI-optimized execution logic for autonomous workflows
 * 
 * Core component responsible for orchestrating workflow node execution.
 * Designed for AI-native workflows with composable, deterministic execution.
 * 
 * Key principles from VISION.md:
 * - AI-Native: Optimized for AI-generated workflows (dynamic, programmatic creation)
 * - Deterministic: Each node execution is explainable, testable, and predictable
 * - Composable: Universal execution patterns that work with any node type
 * - Service Agnostic: Execution logic independent of specific node implementations
 * 
 * Enhanced with P2 features:
 * - Parallel Node Execution: Execute independent nodes concurrently for improved performance
 * - DAG Analysis: Build dependency graphs and optimize execution paths
 * - Circuit Breaker per Service: Not per node instance for better resource management
 * 
 * @example
 * ```typescript
 * const orchestrator = new ExecutionOrchestrator(nodeRegistry);
 * await orchestrator.executeNode(workflow, execution, 'startNode');
 * // Or execute entire workflow with parallel optimization
 * await orchestrator.executeWorkflow(workflow, execution);
 * ```
 */
export class ExecutionOrchestrator {
  private circuitBreakerRegistry: CircuitBreakerRegistry;
  private variableResolver: VariableResolver;
  private dependencyCache = new Map<string, [string, string[]][]>();

  constructor(
    private nodeRegistry: NodeRegistry,
    circuitBreakerRegistry: CircuitBreakerRegistry | undefined,
    private tenantContext: TenantContext | undefined,
    private hooks: ExecutionHooks | undefined
  ) {
    this.circuitBreakerRegistry = circuitBreakerRegistry || new CircuitBreakerRegistry();
    // Initialize secure variable resolver with default configuration
    this.variableResolver = new VariableResolver();
  }

  /**
   * Returns the shared CircuitBreakerRegistry instance.
   * Use this when constructing a new orchestrator that must share circuit breaker
   * state with the original (e.g. for hooks-based delegation in WorkflowEngine).
   */
  getCircuitBreakerRegistry(): CircuitBreakerRegistry {
    return this.circuitBreakerRegistry;
  }

  /**
   * Shared node preparation and execution logic.
   *
   * Handles: node lookup, currentNode assignment, logger creation, resilience
   * config, variable resolution, validation, execution with resilience, result
   * storage, success/failure logging, and NodeError construction.
   *
   * Callers retain their own hook invocation, next-node routing, and
   * error-handling strategies.
   *
   * @param workflow - The workflow definition
   * @param execution - Current execution state
   * @param nodeId - ID of the node to execute
   * @param beforeExecuteHook - Optional hook called after validation but before execution
   * @returns Structured result for caller-specific post-processing
   * @private
   */
  private async prepareAndExecuteNode(
    workflow: WorkflowDefinition,
    execution: WorkflowExecution,
    nodeId: string,
    beforeExecuteHook?: () => Promise<void>
  ): Promise<{
    result: NodeResult;
    nodeError?: NodeError;
    hasResilienceData: boolean;
    nodeDef: NodeDefinition;
    wfLogger: WorkflowLogger;
  }> {
    const nodeDef = workflow.nodes[nodeId];
    if (!nodeDef) {
      throw new Error(`Node not found: ${nodeId}`);
    }

    const nodeImpl = this.nodeRegistry.get(nodeDef.type);
    if (!nodeImpl) {
      throw new Error(`Node type not registered: ${nodeDef.type}`);
    }

    execution.currentNode = nodeId;

    const wfLogger = createWorkflowLogger({
      tenantId: this.tenantContext?.tenantId,
      executionId: execution.id,
      workflowId: execution.workflowId,
    });

    const resilienceConfig = this.getResilienceConfig(nodeDef);
    const resolvedConfig = this.resolveVariables(nodeDef.config, execution.variables, execution.results, wfLogger);

    wfLogger.nodeStarted(nodeId, nodeDef.type, resolvedConfig);

    const context: NodeContext = this.createNodeContext(execution);

    if (nodeImpl.validate) {
      const validation = nodeImpl.validate(resolvedConfig);
      if (!validation.valid) {
        throw new Error(`Node validation failed (${nodeId}): ${validation.errors.join(', ')}`);
      }
    }

    if (beforeExecuteHook) {
      await beforeExecuteHook();
    }

    const result: NodeResult = await this.executeWithResilience(
      nodeImpl,
      resolvedConfig,
      context,
      nodeId,
      nodeDef.type,
      resilienceConfig,
      this.tenantContext
    );

    execution.results[nodeId] = {
      success: result.success,
      data: result.data,
      error: result.error,
      executedAt: Date.now()
    };

    let nodeError: NodeError | undefined;
    let hasResilienceData = false;

    if (result.success) {
      wfLogger.nodeCompleted(nodeId, nodeDef.type, result.data);
    } else {
      hasResilienceData = !!(result.data && result.data.workflowError && result.data.attempts);

      nodeError = {
        nodeId,
        nodeType: nodeDef.type,
        error: result.error || 'Unknown error',
        category: hasResilienceData ? result.data.workflowError.category : undefined,
        timestamp: Date.now(),
        recoverable: hasResilienceData ? result.data.workflowError.recoverable : false,
        recoverySuggestions: hasResilienceData ? result.data.recoverySuggestions : undefined
      };

      if (!execution.nodeErrors) {
        execution.nodeErrors = [];
      }
      execution.nodeErrors.push(nodeError);

      wfLogger.nodeFailed(
        nodeId,
        nodeDef.type,
        nodeError.error,
        nodeError.recoverable,
        nodeError.recoverySuggestions
      );
    }

    return { result, nodeError, hasResilienceData, nodeDef, wfLogger };
  }

  /**
   * Executes a single node within a workflow execution context
   *
   * Enhanced with Phase 3 resilience patterns:
   * - Retry mechanisms with configurable policies
   * - Timeout protection for all node executions
   * - Circuit breaker pattern for external services
   * - Enhanced error handling with categorization
   *
   * Core execution logic that:
   * - Resolves variables in node configuration
   * - Creates execution context for AI-native workflows
   * - Validates node configuration before execution
   * - Handles node execution results and error scenarios
   * - Manages sequential execution flow
   *
   * @param workflow - The workflow definition containing node definitions
   * @param execution - Current execution state with variables and results
   * @param nodeId - ID of the node to execute
   * @returns Promise that resolves when node execution completes
   * @throws Error if node is not found, not registered, or execution fails
   */
  async executeNode(
    workflow: WorkflowDefinition,
    execution: WorkflowExecution,
    nodeId: string
  ): Promise<void> {
    if (!nodeId || execution.status !== 'running') {
      return;
    }

    const { result, hasResilienceData, nodeDef, wfLogger } = await this.prepareAndExecuteNode(
      workflow,
      execution,
      nodeId,
      () => this.hooks?.beforeNode?.(workflow, execution, nodeId) ?? Promise.resolve()
    );

    if (result.success) {
      await this.hooks?.afterNode?.(workflow, execution, nodeId);
    }

    if (!result.success) {
      if (nodeDef.onError) {
        wfLogger.info(`Executing error handler -> ${nodeDef.onError}`);
        await this.executeNode(workflow, execution, nodeDef.onError);
        return;
      } else if (hasResilienceData) {
        return;
      } else {
        throw new Error(`Node execution failed (${nodeId}): ${result.error}`);
      }
    }

    // Detect waiting signal — node is requesting execution pause (e.g. WaitForApprovalNode)
    if (result.success && result.data?.waiting === true) {
      // Store the result data in variables before pausing
      this.updateExecutionVariables(execution, nodeId, result);
      // Set execution to paused — orchestrator halts further node traversal
      execution.status = 'paused';
      execution.currentNode = nodeId;
      return; // Do NOT call determineNextNode — execution is suspended
    }

    this.updateExecutionVariables(execution, nodeId, result);

    const nextNodeId = this.determineNextNode(result, nodeDef);
    if (nextNodeId) {
      await this.executeNode(workflow, execution, nextNodeId);
    }
  }

  /**
   * Creates a node execution context for AI-native workflows
   * 
   * @param execution - Current workflow execution state
   * @returns NodeContext with workflow metadata and state
   * @private
   */
  private createNodeContext(execution: WorkflowExecution): NodeContext {
    return {
      workflowId: execution.workflowId,
      executionId: execution.id,
      variables: execution.variables,
      previousResults: { ...execution.results }
    };
  }

  /**
   * Updates execution variables with node result data
   * Enables seamless data flow between nodes in AI-generated workflows
   * 
   * @param execution - Current workflow execution
   * @param nodeId - ID of the executed node
   * @param result - Node execution result
   * @private
   */
  private updateExecutionVariables(
    execution: WorkflowExecution,
    nodeId: string,
    result: NodeResult
  ): void {
    if (result.data) {
      execution.variables[`${nodeId}_result`] = result.data;
      execution.variables.last_result = result.data;
    }
  }

  /**
   * Determines the next node to execute based on result and node definition
   * Supports both explicit next node specification and conditional routing
   * 
   * @param result - Node execution result
   * @param nodeDef - Node definition from workflow
   * @returns Next node ID or undefined if execution should end
   * @private
   */
  private determineNextNode(result: NodeResult, nodeDef: NodeDefinition): string | undefined {
    if (result.nextNode) {
      // Node explicitly specified next node (e.g., conditional routing)
      return result.nextNode;
    } else if (nodeDef.next) {
      // Use the next node defined in the workflow
      return nodeDef.next;
    }
    return undefined;
  }

  /**
   * Resolves variable placeholders in node configuration
   *
   * Critical for AI-generated workflows that use dynamic variable references.
   * Supports variable resolution from:
   * - Workflow variables: {{variable_name}}
   * - Node results: {{node_id.data}} or {{node_id.success}}
   * - Nested object access: {{user.profile.email}}
   *
   * @param config - Node configuration with variable placeholders
   * @param variables - Available workflow variables
   * @param results - Results from previously executed nodes
   * @param wfLogger - Optional workflow logger for reporting unresolved variables
   * @returns Resolved configuration with variables substituted
   */
  resolveVariables(
    config: Record<string, any>,
    variables: Record<string, any>,
    results: Record<string, any>,
    wfLogger?: WorkflowLogger
  ): Record<string, any> {
    const resolved: Record<string, any> = {};
    const unresolvedVars: string[] = [];

    for (const [key, value] of Object.entries(config)) {
      const result = this.resolveValue(value, variables, results, unresolvedVars);
      resolved[key] = result;
    }

    // Log any unresolved variables
    if (unresolvedVars.length > 0 && wfLogger) {
      const uniqueVars = [...new Set(unresolvedVars)];
      for (const varName of uniqueVars) {
        wfLogger.warn(`Unresolved variable: {{${varName}}} - Variable not found in workflow variables or node results`);
      }
    }

    return resolved;
  }

  /**
   * Resolves variable placeholders in a single value
   *
   * Handles both complete variable replacement and partial string interpolation.
   * Essential for AI workflows that need dynamic configuration generation.
   *
   * @param value - Value that may contain variable placeholders
   * @param variables - Available workflow variables
   * @param results - Results from previously executed nodes
   * @param unresolvedVars - Optional array to collect unresolved variable names
   * @returns Resolved value with variables substituted
   */
  resolveValue(
    value: any,
    variables: Record<string, any>,
    results: Record<string, any>,
    unresolvedVars?: string[]
  ): any {
    if (typeof value === 'string') {
      // Check if the entire string is just a single variable reference
      const singleVarMatch = value.match(/^\{\{([^}]+)\}\}$/);
      if (singleVarMatch) {
        const varName = singleVarMatch[1].trim();

        // Check if it's a result reference
        if (varName.includes('.')) {
          const [nodeId, ...pathParts] = varName.split('.');
          const path = pathParts.join('.');

          if (results[nodeId]) {
            const nodeResult = results[nodeId];
            // Support both .data and .output as aliases for accessing node result data
            if ((path === 'data' || path === 'output') && nodeResult.data) {
              // Smart handling for HTTP request results
              // If this is an HTTP request result and user asks for .data/.output,
              // check if it's the wrapper format and return the actual response data
              if (this.isHttpRequestResult(nodeResult.data)) {
                return nodeResult.data.data;
              }
              return nodeResult.data;
            }
            if (path === 'success') {
              return nodeResult.success;
            }
            if (path === 'error') {
              return nodeResult.error;
            }
            // Handle nested path in result data with .data or .output prefix
            if (nodeResult.data && (path.startsWith('data.') || path.startsWith('output.'))) {
              const nestedPath = path.replace(/^(data|output)\./, '');
              const nestedResult = this.getNestedValue(nodeResult.data, nestedPath);
              if (nestedResult === undefined && unresolvedVars) {
                unresolvedVars.push(varName);
              }
              return nestedResult;
            }
            // Handle direct path in result data
            const directResult = this.getNestedValue(nodeResult.data, path);
            if (directResult === undefined && unresolvedVars) {
              unresolvedVars.push(varName);
            }
            return directResult;
          }
          // Node not found in results - continue to check variables below
        }

        // Check if it's a direct node reference (like {{filter_completed}})
        if (results[varName]) {
          const nodeResult = results[varName];
          // For successful node results, return the data directly
          if (nodeResult.success && nodeResult.data !== undefined) {
            return nodeResult.data;
          }
          // For failed results, return the whole result object
          return nodeResult;
        }

        // Check variables (return actual object/value, not string conversion)
        if (variables[varName] !== undefined) {
          return variables[varName];
        }

        // Check for nested variable access
        if (varName.includes('.')) {
          const nestedValue = this.getNestedValue(variables, varName);
          if (nestedValue !== undefined) {
            return nestedValue;
          }
        }

        // Variable not found - track it
        if (unresolvedVars) {
          unresolvedVars.push(varName);
        }
      }

      // Replace variable references in string (for partial replacements)
      return value.replace(/\{\{([^}]+)\}\}/g, (match, varName) => {
        const trimmedVarName = varName.trim();

        // Check if it's a result reference (e.g., {{node_id.data}})
        if (trimmedVarName.includes('.')) {
          const [nodeId, ...pathParts] = trimmedVarName.split('.');
          const path = pathParts.join('.');

          if (results[nodeId]) {
            const nodeResult = results[nodeId];
            // Support both .data and .output as aliases in string interpolation
            if ((path === 'data' || path === 'output') && nodeResult.data) {
              return String(nodeResult.data);
            }
            if (path === 'success') {
              return String(nodeResult.success);
            }
            if (path === 'error') {
              return String(nodeResult.error);
            }
            // Handle nested path in result data with .data or .output prefix
            if (nodeResult.data && (path.startsWith('data.') || path.startsWith('output.'))) {
              const nestedPath = path.replace(/^(data|output)\./, '');
              const nestedResult = this.getNestedValue(nodeResult.data, nestedPath);
              if (nestedResult !== undefined) {
                return String(nestedResult);
              }
            }
            // Handle direct path in result data
            const directResult = this.getNestedValue(nodeResult.data, path);
            if (directResult !== undefined) {
              return String(directResult);
            }
          }
        }

        // Check variables (convert to string for partial replacement)
        if (variables[trimmedVarName] !== undefined) {
          const varValue = variables[trimmedVarName];
          return typeof varValue === 'object' ? JSON.stringify(varValue) : String(varValue);
        }

        // Check for nested variable access
        if (trimmedVarName.includes('.')) {
          const nestedValue = this.getNestedValue(variables, trimmedVarName);
          if (nestedValue !== undefined) {
            return typeof nestedValue === 'object' ? JSON.stringify(nestedValue) : String(nestedValue);
          }
        }

        // Track unresolved variable
        if (unresolvedVars) {
          unresolvedVars.push(trimmedVarName);
        }

        // Return original match if no substitution found
        return match;
      });
    } else if (Array.isArray(value)) {
      return value.map(item => this.resolveValue(item, variables, results, unresolvedVars));
    } else if (typeof value === 'object' && value !== null) {
      const resolved: Record<string, any> = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.resolveValue(v, variables, results, unresolvedVars);
      }
      return resolved;
    }

    return value;
  }

  /**
   * Retrieves nested values from objects using dot notation with security protections.
   * 
   * Essential for AI workflows that need to access complex data structures
   * generated by previous nodes in the execution chain.
   * 
   * Uses the secure VariableResolver to prevent:
   * - Prototype pollution attacks
   * - Access to dangerous properties (__proto__, constructor, etc.)
   * - Excessive depth traversal
   * 
   * @param obj - Object to traverse
   * @param path - Dot-separated path (e.g., "user.profile.email")
   * @returns Value at the specified path, or undefined if not found
   * @private
   */
  private getNestedValue(obj: any, path: string): any {
    // Use secure variable resolver to prevent security vulnerabilities
    return this.variableResolver.getNestedValue(obj, path);
  }

  /**
   * Checks if a result object has the structure of an HTTP request response
   * 
   * HTTP request results have the structure: { status, statusText, headers, data }
   * where 'data' contains the actual response body
   * 
   * @param resultData - The result data to check
   * @returns True if this looks like an HTTP request result
   * @private
   */
  private isHttpRequestResult(resultData: any): boolean {
    return (
      typeof resultData === 'object' &&
      resultData !== null &&
      'status' in resultData &&
      'statusText' in resultData &&
      'headers' in resultData &&
      'data' in resultData &&
      typeof resultData.status === 'number'
    );
  }


  /**
   * Gets resilience configuration for a node
   * 
   * Combines node-specific configuration with appropriate defaults
   * based on the node type for AI-native workflow optimization.
   * 
   * @param nodeDef - Node definition from workflow
   * @returns Resilience configuration to use for this node
   * @private
   */
  private getResilienceConfig(nodeDef: NodeDefinition): ResilienceConfig {
    // Start with node-specific resilience config if provided
    if (nodeDef.resilience) {
      return nodeDef.resilience;
    }

    // Apply defaults based on node type
    switch (nodeDef.type) {
      case 'ai_completion':
      case 'langchain':
      case 'llm':
      case 'agent':
        return DEFAULT_RESILIENCE_CONFIGS.AI_COMPLETION;

      case 'http_request':
      case 'web_scraper':
        return DEFAULT_RESILIENCE_CONFIGS.HTTP_REQUEST;

      case 'assert':
      case 'conditional':
        return DEFAULT_RESILIENCE_CONFIGS.VALIDATION;

      default:
        return DEFAULT_RESILIENCE_CONFIGS.UTILITY;
    }
  }

  /**
   * Executes a node with comprehensive resilience patterns
   * 
   * Implements retry, timeout, and circuit breaker patterns
   * for AI-native workflow reliability.
   * 
   * @param nodeImpl - The node implementation to execute
   * @param config - Resolved node configuration
   * @param context - Execution context
   * @param nodeId - Node identifier
   * @param nodeType - Node type for logging and error handling
   * @param resilienceConfig - Resilience configuration
   * @returns Node execution result
   * @private
   */
  private async executeWithResilience(
    nodeImpl: INodeImplementation,
    config: Record<string, any>,
    context: NodeContext,
    nodeId: string,
    nodeType: string,
    resilienceConfig: ResilienceConfig,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const attempts: ExecutionAttempt[] = [];
    const maxRetries = resilienceConfig.retry?.maxRetries ?? 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const attemptInfo: ExecutionAttempt = {
        attemptNumber: attempt + 1,
        startTime: Date.now(),
        success: false
      };

      try {
        // Execute with timeout if configured
        const result = await this.executeWithTimeout(
          () => this.executeWithCircuitBreaker(nodeImpl, config, context, nodeId, nodeType, resilienceConfig, tenantContext),
          resilienceConfig.timeout?.executionTimeout ?? 30000
        );

        attemptInfo.endTime = Date.now();
        attemptInfo.duration = attemptInfo.endTime - attemptInfo.startTime;
        attemptInfo.success = true;
        attempts.push(attemptInfo);

        logger.debug(`Node execution succeeded`, {
          tenantId: this.tenantContext?.tenantId,
          nodeId,
          nodeType,
          attempt: attempt + 1,
          duration: attemptInfo.duration
        });

        return result;

      } catch (error) {
        attemptInfo.endTime = Date.now();
        attemptInfo.duration = attemptInfo.endTime - attemptInfo.startTime;

        // Create enhanced workflow error
        const workflowError = ErrorHandler.createWorkflowError(
          error,
          nodeId,
          nodeType,
          attempt + 1,
          { config, context }
        );

        attemptInfo.error = workflowError;
        attempts.push(attemptInfo);

        // Check if we should retry
        if (attempt < maxRetries && this.shouldRetryError(error, resilienceConfig)) {
          const retryDelay = this.calculateRetryDelay(attempt, resilienceConfig);

          logger.warn(`Node execution failed, retrying`, {
            tenantId: this.tenantContext?.tenantId,
            nodeId,
            nodeType,
            attempt: attempt + 1,
            maxRetries,
            retryDelay,
            error: workflowError.message,
            category: workflowError.category
          });

          // Wait before retry
          await new Promise(resolve => setTimeout(resolve, retryDelay));
          continue;
        } else {
          // Final failure - log all attempts and throw enhanced error
          logger.error(`Node execution failed after all retries`, {
            tenantId: this.tenantContext?.tenantId,
            nodeId,
            nodeType,
            totalAttempts: attempts.length,
            finalError: workflowError.message,
            category: workflowError.category,
            attempts: attempts.map(a => ({
              attempt: a.attemptNumber,
              success: a.success,
              duration: a.duration,
              error: a.error?.message
            }))
          });

          // Return failure result with enhanced error information
          return {
            success: false,
            error: workflowError.message,
            data: {
              workflowError,
              attempts,
              recoverySuggestions: ErrorHandler.getRecoverySuggestions(workflowError)
            }
          };
        }
      }
    }

    // This should never be reached, but TypeScript requires it
    throw new Error(`Unexpected end of retry loop for node: ${nodeId}`);
  }

  /**
   * Executes a node with timeout protection
   * 
   * @param operation - The operation to execute
   * @param timeoutMs - Timeout in milliseconds
   * @returns Promise that resolves with operation result
   * @private
   */
  private async executeWithTimeout(
    operation: () => Promise<NodeResult>,
    timeoutMs: number
  ): Promise<NodeResult> {
    return TimeoutHandler.executeWithTimeout(operation, timeoutMs);
  }

  /**
   * Executes a node with circuit breaker protection
   * 
   * @param nodeImpl - Node implementation
   * @param config - Node configuration
   * @param context - Execution context
   * @param nodeId - Node identifier
   * @param nodeType - Node type
   * @param resilienceConfig - Resilience configuration
   * @returns Node execution result
   * @private
   */
  private async executeWithCircuitBreaker(
    nodeImpl: INodeImplementation,
    config: Record<string, any>,
    context: NodeContext,
    nodeId: string,
    nodeType: string,
    resilienceConfig: ResilienceConfig,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    // Use circuit breaker if configured and node type suggests external service
    if (resilienceConfig.circuitBreaker && this.requiresCircuitBreaker(nodeType)) {
      const serviceName = `${nodeType}-${nodeId}`;

      return this.circuitBreakerRegistry.execute(
        serviceName,
        () => nodeImpl.execute(config, context, tenantContext),
        resilienceConfig.circuitBreaker
      );
    } else {
      // Execute directly without circuit breaker
      return nodeImpl.execute(config, context, tenantContext);
    }
  }

  /**
   * Determines if a node type requires circuit breaker protection
   * 
   * @param nodeType - The node type to check
   * @returns True if circuit breaker should be used
   * @private
   */
  private requiresCircuitBreaker(nodeType: string): boolean {
    const externalServiceNodes = [
      'http_request',
      'web_scraper',
      'ai_completion',
      'langchain',
      'file_read',
      'file_write'
    ];

    return externalServiceNodes.includes(nodeType);
  }

  /**
   * Determines if an error should trigger a retry
   * 
   * @param error - The error that occurred
   * @param resilienceConfig - Resilience configuration
   * @returns True if the error should be retried
   * @private
   */
  private shouldRetryError(error: any, resilienceConfig: ResilienceConfig): boolean {
    if (!resilienceConfig.retry) {
      return false;
    }

    return ErrorHandler.shouldRetry(
      error,
      resilienceConfig.retry.retryableErrors,
      resilienceConfig.retry.retryableStatusCodes
    );
  }

  /**
   * Calculates retry delay with exponential backoff and jitter
   * 
   * @param attempt - Current attempt number (0-based)
   * @param resilienceConfig - Resilience configuration
   * @returns Delay in milliseconds
   * @private
   */
  private calculateRetryDelay(attempt: number, resilienceConfig: ResilienceConfig): number {
    if (!resilienceConfig.retry) {
      return 0;
    }

    return ErrorHandler.calculateRetryDelay(
      attempt,
      resilienceConfig.retry.retryDelay,
      resilienceConfig.retry.backoffMultiplier,
      resilienceConfig.retry.maxDelay,
      resilienceConfig.retry.jitter
    );
  }

  /**
   * Gets circuit breaker statistics for monitoring
   * 
   * @returns Map of circuit breaker statistics
   */
  getCircuitBreakerStats(): Map<string, import('../types/resilience').CircuitBreakerStats> {
    return this.circuitBreakerRegistry.getAllStats();
  }

  /**
   * Resets all circuit breakers (useful for testing or manual recovery)
   */
  resetCircuitBreakers(): void {
    this.circuitBreakerRegistry.resetAll();
  }

  // ============================================
  // P2 ENHANCEMENT: PARALLEL NODE EXECUTION FOR DAGS
  // ============================================

  /**
   * Execute entire workflow with parallel optimization for DAGs
   * 
   * Analyzes node dependencies and executes independent nodes concurrently
   * for improved performance. Falls back to sequential execution if not a DAG.
   * 
   * @param workflow - The workflow definition to execute
   * @param execution - Current execution state
   * @param startNodeId - Optional starting node (defaults to first node or 'start')
   * @returns Promise that resolves when workflow execution completes
   */
  async executeWorkflow(
    workflow: WorkflowDefinition,
    execution: WorkflowExecution,
    startNodeId?: string
  ): Promise<void> {
    if (execution.status !== 'running') {
      return;
    }

    // Build dependency graph for the workflow
    const dependencyMap = this.buildDependencyMap(workflow);

    // Check if this is a simple linear workflow (can use existing sequential logic)
    const isLinearWorkflow = this.isLinearWorkflow(workflow, dependencyMap);

    if (isLinearWorkflow) {
      logger.debug('Executing linear workflow sequentially', {
        workflowId: execution.workflowId,
        nodeCount: Object.keys(workflow.nodes).length
      });

      // Use existing sequential execution for simple workflows
      const firstNodeId = startNodeId || this.findStartNode(workflow);
      if (firstNodeId) {
        await this.executeNode(workflow, execution, firstNodeId);
      }
      return;
    }

    logger.info('Executing DAG workflow with parallel optimization', {
      workflowId: execution.workflowId,
      nodeCount: Object.keys(workflow.nodes).length,
      parallelizable: true
    });

    // Execute DAG with parallel optimization
    await this.executeDAG(workflow, execution, dependencyMap, startNodeId);
  }

  /**
   * Execute a DAG (Directed Acyclic Graph) workflow with parallel optimization
   * 
   * @param workflow - The workflow definition
   * @param execution - Current execution state
   * @param dependencyMap - Pre-built dependency map
   * @param startNodeId - Optional starting node
   * @private
   */
  private async executeDAG(
    workflow: WorkflowDefinition,
    execution: WorkflowExecution,
    dependencyMap: Map<string, string[]>,
    startNodeId?: string
  ): Promise<void> {
    const allNodeIds = Object.keys(workflow.nodes);
    const completedNodes = new Set<string>();
    const inProgressNodes = new Set<string>();

    // Find initial nodes that can be executed (no dependencies or start node)
    let readyNodes: string[];
    if (startNodeId && workflow.nodes[startNodeId]) {
      readyNodes = [startNodeId];
    } else {
      readyNodes = this.findReadyNodes(allNodeIds, dependencyMap, execution, completedNodes);
    }

    logger.debug('Starting DAG execution', {
      workflowId: execution.workflowId,
      totalNodes: allNodeIds.length,
      initialReadyNodes: readyNodes.length,
      readyNodes
    });

    // Execute nodes in parallel batches
    while (readyNodes.length > 0 && execution.status === 'running') {
      // Create an immutable snapshot of execution state for each parallel branch.
      // This prevents concurrent branches from mutating shared state (results,
      // variables, last_result) — a critical correctness requirement for DAG execution.
      const branchSnapshots = readyNodes.map(nodeId => ({
        nodeId,
        snapshot: structuredClone(execution) as WorkflowExecution
      }));

      // Execute all ready nodes in parallel, each with its own isolated snapshot
      const nodePromises = branchSnapshots.map(async ({ nodeId, snapshot }) => {
        inProgressNodes.add(nodeId);

        try {
          await this.executeSingleNodeInDAG(workflow, snapshot, nodeId);
          return { nodeId, success: true, snapshot };
        } catch (error) {
          logger.error(`Node execution failed in DAG: ${nodeId}`, {
            error: error instanceof Error ? error.message : String(error),
            workflowId: execution.workflowId
          });
          return { nodeId, success: false, error, snapshot };
        }
      });

      // Wait for all nodes in this batch to complete
      const results = await Promise.all(nodePromises);

      // Process results and update completed nodes.
      // Merge only the specific node's result from each branch snapshot back into
      // the main execution — do NOT blindly merge variables to avoid cross-branch
      // contamination.
      for (const result of results) {
        inProgressNodes.delete(result.nodeId);

        if (result.success) {
          // Merge this node's result from the branch snapshot into the main execution
          if (result.snapshot.results[result.nodeId] !== undefined) {
            execution.results[result.nodeId] = result.snapshot.results[result.nodeId];
          }
          // Merge this node's scoped variable (e.g. nodeId_result) but not last_result
          // to avoid race conditions where the last branch to write wins arbitrarily
          const scopedKey = `${result.nodeId}_result`;
          if (result.snapshot.variables[scopedKey] !== undefined) {
            execution.variables[scopedKey] = result.snapshot.variables[scopedKey];
          }
          // Track node errors from branches
          if (result.snapshot.nodeErrors && result.snapshot.nodeErrors.length > 0) {
            const branchErrors = result.snapshot.nodeErrors.filter(
              e => e.nodeId === result.nodeId
            );
            if (branchErrors.length > 0) {
              if (!execution.nodeErrors) {
                execution.nodeErrors = [];
              }
              execution.nodeErrors.push(...branchErrors);
            }
          }

          completedNodes.add(result.nodeId);
          logger.debug(`Node completed in DAG: ${result.nodeId}`, {
            workflowId: execution.workflowId,
            completedCount: completedNodes.size,
            totalCount: allNodeIds.length
          });
        } else {
          // Handle node failure - stop workflow execution
          execution.status = 'failed';
          execution.error = `Node execution failed: ${result.nodeId}`;
          logger.error(`DAG execution failed at node: ${result.nodeId}`, {
            workflowId: execution.workflowId,
            error: result.error
          });
          return;
        }
      }



      // Find next batch of ready nodes
      readyNodes = this.findReadyNodes(allNodeIds, dependencyMap, execution, completedNodes);

      logger.debug(`DAG execution batch complete`, {
        workflowId: execution.workflowId,
        completedNodes: completedNodes.size,
        nextReadyNodes: readyNodes.length,
        remainingNodes: allNodeIds.length - completedNodes.size
      });
    }

    // Check if all nodes were executed
    if (completedNodes.size === allNodeIds.length) {
      logger.info('DAG execution completed successfully', {
        workflowId: execution.workflowId,
        totalNodes: allNodeIds.length,
        executionTime: Date.now() - execution.startedAt
      });
    } else if (execution.status === 'running') {
      // Some nodes couldn't be executed - possible circular dependency or missing dependencies
      const remainingNodes = allNodeIds.filter(id => !completedNodes.has(id));
      logger.error('DAG execution incomplete - possible circular dependencies', {
        workflowId: execution.workflowId,
        completedNodes: completedNodes.size,
        remainingNodes: remainingNodes,
        totalNodes: allNodeIds.length
      });

      execution.status = 'failed';
      execution.error = `Workflow execution incomplete. Remaining nodes: ${remainingNodes.join(', ')}`;
    }
  }

  /**
   * Execute a single node within a DAG workflow.
   * Similar to executeNode but doesn't handle sequential flow (next node) or hooks.
   *
   * @param workflow - The workflow definition
   * @param execution - Current execution state
   * @param nodeId - ID of the node to execute
   * @private
   */
  private async executeSingleNodeInDAG(
    workflow: WorkflowDefinition,
    execution: WorkflowExecution,
    nodeId: string
  ): Promise<void> {
    const { result, nodeDef, wfLogger } = await this.prepareAndExecuteNode(
      workflow,
      execution,
      nodeId
    );

    if (!result.success) {
      if (nodeDef.onError) {
        wfLogger.info(`Executing error handler -> ${nodeDef.onError}`);
        await this.executeSingleNodeInDAG(workflow, execution, nodeDef.onError);
        return;
      } else {
        throw new Error(`Node execution failed (${nodeId}): ${result.error}`);
      }
    }

    this.updateExecutionVariables(execution, nodeId, result);
  }

  /**
   * Build a dependency map for the workflow
   * Maps each node to its dependencies (nodes that must execute before it)
   * 
   * @param workflow - The workflow definition
   * @returns Map of nodeId to array of dependency nodeIds
   * @private
   */
  private buildDependencyMap(workflow: WorkflowDefinition): Map<string, string[]> {
    const cacheKey = JSON.stringify(Object.keys(workflow.nodes).sort());
    if (this.dependencyCache.has(cacheKey)) {
      return new Map(this.dependencyCache.get(cacheKey)!.map(([k, v]) => [k, [...v]]));
    }

    const dependencyMap = new Map<string, string[]>();
    const allNodeIds = Object.keys(workflow.nodes);

    // Initialize all nodes with empty dependencies
    for (const nodeId of allNodeIds) {
      dependencyMap.set(nodeId, []);
    }

    // Build dependencies by analyzing node references
    for (const [nodeId, nodeDef] of Object.entries(workflow.nodes)) {
      const dependencies = this.findNodeDependencies(nodeDef, allNodeIds);
      dependencyMap.set(nodeId, dependencies);
    }

    // Also consider explicit 'next' relationships as reverse dependencies
    for (const [nodeId, nodeDef] of Object.entries(workflow.nodes)) {
      if (nodeDef.next && workflow.nodes[nodeDef.next]) {
        const nextNodeDeps = dependencyMap.get(nodeDef.next) || [];
        if (!nextNodeDeps.includes(nodeId)) {
          nextNodeDeps.push(nodeId);
          dependencyMap.set(nodeDef.next, nextNodeDeps);
        }
      }
    }

    // Cache the result
    const cacheValue = Array.from(dependencyMap.entries());
    this.dependencyCache.set(cacheKey, cacheValue);

    logger.debug('Built dependency map', {
      nodeCount: allNodeIds.length,
      totalDependencies: Array.from(dependencyMap.values()).reduce((sum, deps) => sum + deps.length, 0)
    });

    return dependencyMap;
  }

  /**
   * Find dependencies for a single node by analyzing variable references
   * 
   * @param nodeDef - Node definition to analyze
   * @param allNodeIds - All available node IDs in the workflow
   * @returns Array of node IDs that this node depends on
   * @private
   */
  private findNodeDependencies(nodeDef: NodeDefinition, allNodeIds: string[]): string[] {
    const dependencies = new Set<string>();

    // Recursively search for variable references in node configuration
    const findVariableReferences = (obj: any): void => {
      if (typeof obj === 'string') {
        // Find variable references like {{node_id}} or {{node_id.data}}
        const matches = obj.match(/\{\{([^}]+)\}\}/g);
        if (matches) {
          for (const match of matches) {
            const varName = match.slice(2, -2).trim();
            const nodeIdPart = varName.split('.')[0];

            // Check if this references another node's result
            if (allNodeIds.includes(nodeIdPart)) {
              dependencies.add(nodeIdPart);
            }
          }
        }
      } else if (Array.isArray(obj)) {
        obj.forEach(findVariableReferences);
      } else if (typeof obj === 'object' && obj !== null) {
        Object.values(obj).forEach(findVariableReferences);
      }
    };

    findVariableReferences(nodeDef.config);

    return Array.from(dependencies);
  }

  /**
   * Find nodes that are ready to execute (all dependencies satisfied)
   * 
   * @param allNodeIds - All node IDs in the workflow
   * @param dependencyMap - Dependency map for the workflow
   * @param execution - Current execution state
   * @param completedNodes - Set of already completed nodes
   * @returns Array of node IDs ready for execution
   * @private
   */
  private findReadyNodes(
    allNodeIds: string[],
    dependencyMap: Map<string, string[]>,
    execution: WorkflowExecution,
    completedNodes: Set<string> = new Set()
  ): string[] {
    const readyNodes: string[] = [];

    for (const nodeId of allNodeIds) {
      // Skip if already completed or has results (from previous execution)
      if (completedNodes.has(nodeId) || execution.results[nodeId]) {
        continue;
      }

      const dependencies = dependencyMap.get(nodeId) || [];

      // Check if all dependencies are satisfied
      const allDependenciesMet = dependencies.every(depNodeId =>
        completedNodes.has(depNodeId) || execution.results[depNodeId]?.success
      );

      if (allDependenciesMet) {
        readyNodes.push(nodeId);
      }
    }

    return readyNodes;
  }

  /**
   * Check if a workflow is linear (no parallel branches)
   * 
   * @param workflow - The workflow definition
   * @param dependencyMap - Dependency map for the workflow
   * @returns True if the workflow is linear (sequential)
   * @private
   */
  private isLinearWorkflow(workflow: WorkflowDefinition, dependencyMap: Map<string, string[]>): boolean {
    const allNodeIds = Object.keys(workflow.nodes);

    // A linear workflow has at most one node with no dependencies (start)
    // and each node has at most one dependency
    let noDepCount = 0;

    for (const nodeId of allNodeIds) {
      const dependencies = dependencyMap.get(nodeId) || [];

      if (dependencies.length === 0) {
        noDepCount++;
        if (noDepCount > 1) {
          return false; // Multiple entry points = not linear
        }
      } else if (dependencies.length > 1) {
        return false; // Multiple dependencies = not linear
      }
    }

    return true;
  }

  /**
   * Find the starting node for workflow execution
   * 
   * @param workflow - The workflow definition
   * @returns The starting node ID or undefined
   * @private
   */
  private findStartNode(workflow: WorkflowDefinition): string | undefined {
    // Look for a node explicitly named 'start'
    if (workflow.nodes['start']) {
      return 'start';
    }

    // Find the first node that's not referenced as 'next' by any other node
    const referencedNodes = new Set<string>();
    for (const nodeDef of Object.values(workflow.nodes)) {
      if (nodeDef.next) {
        referencedNodes.add(nodeDef.next);
      }
    }

    // Return the first node that's not referenced by others
    const unreferencedNodes = Object.keys(workflow.nodes).filter(id => !referencedNodes.has(id));
    return unreferencedNodes[0];
  }
}

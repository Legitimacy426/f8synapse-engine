/**
 * ObservabilityManager - Central AI-Native Observability System
 * 
 * Coordinates metrics collection, health monitoring, and distributed tracing
 * for comprehensive workflow engine observability.
 * 
 * Key principles from VISION.md:
 * - Service Agnostic: Universal observability that works with any monitoring backend
 * - AI-Native: Observability optimized for AI-generated workflow patterns
 * - Deterministic: Each observability operation is explainable and measurable
 * - Composable: Universal observability patterns across all system components
 */

import { logger } from '../utils/logger';
import {
  ObservabilityConfig,
  DashboardData,
  SystemHealth,
  WorkflowAnalytics,
  Alert,
  DEFAULT_OBSERVABILITY_CONFIGS,
  NodeExecutionMetric
} from '../types/observability';
import { UUID } from '../types/common';
import { WorkflowExecution } from '../types/node';
import { MetricsCollector } from './metrics/MetricsCollector';
import { HealthMonitor } from './health/HealthMonitor';
import { TracingManager } from './tracing/TracingManager';
import { StorageManager } from '../persistence/StorageManager';

/**
 * Central ObservabilityManager for AI-Native workflow engine monitoring
 * 
 * Provides unified observability through:
 * - Real-time metrics collection and analysis
 * - Comprehensive health monitoring and alerting
 * - Distributed tracing for performance optimization
 * - AI workflow pattern analytics
 * - Service-agnostic monitoring backend integration
 */
export class ObservabilityManager {
  private metricsCollector: MetricsCollector;
  private healthMonitor: HealthMonitor;
  private tracingManager: TracingManager;
  private isInitialized = false;
  private startTime = Date.now();

  // Execution tracking for analytics
  private activeExecutions = new Map<UUID, {
    workflowId: UUID;
    workflowName?: string;
    startTime: number;
    traceContext?: any;
  }>();

  // Workflow analytics cache
  private workflowAnalytics = new Map<string, WorkflowAnalytics>();
  private analyticsUpdateInterval?: NodeJS.Timeout;

  constructor(
    config: ObservabilityConfig,
    storageManager?: StorageManager
  ) {
    // Initialize component managers
    this.metricsCollector = new MetricsCollector(config.metrics);
    this.healthMonitor = new HealthMonitor(config.health, storageManager);
    this.tracingManager = new TracingManager(config.tracing);

    logger.info('ObservabilityManager created', {
      enabled: config.enabled,
      environment: config.environment,
      serviceName: config.serviceName,
      components: {
        metrics: config.metrics.enabled,
        health: config.health.enabled,
        tracing: config.tracing.enabled,
        dashboard: config.dashboard.enabled
      }
    });
  }

  /**
   * Create ObservabilityManager from environment configuration
   */
  static fromEnvironment(storageManager?: StorageManager): ObservabilityManager {
    const environment = process.env.NODE_ENV || 'development';
    const config = environment === 'production' 
      ? DEFAULT_OBSERVABILITY_CONFIGS.PRODUCTION
      : DEFAULT_OBSERVABILITY_CONFIGS.DEVELOPMENT;

    // Override with environment variables if provided
    const envConfig = {
      ...config,
      enabled: process.env.OBSERVABILITY_ENABLED === 'true' || config.enabled,
      environment: process.env.OBSERVABILITY_ENVIRONMENT || config.environment,
      serviceName: process.env.OBSERVABILITY_SERVICE_NAME || config.serviceName,
      serviceVersion: process.env.OBSERVABILITY_SERVICE_VERSION || config.serviceVersion
    };

    return new ObservabilityManager(envConfig, storageManager);
  }

  // ============================================
  // LIFECYCLE MANAGEMENT
  // ============================================

  /**
   * Initialize all observability components
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      logger.info('Initializing ObservabilityManager...');

      // Initialize components in parallel
      await Promise.all([
        this.metricsCollector.start(),
        this.healthMonitor.start(),
        this.tracingManager.initialize()
      ]);

      // Start analytics update interval
      this.startAnalyticsUpdates();

      this.isInitialized = true;

      logger.info('ObservabilityManager initialized successfully', {
        uptime: Date.now() - this.startTime,
        components: {
          metrics: 'started',
          health: 'started', 
          tracing: 'initialized'
        }
      });

    } catch (error) {
      logger.error('Failed to initialize ObservabilityManager', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Shutdown all observability components gracefully
   */
  async shutdown(): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    logger.info('Shutting down ObservabilityManager...');

    try {
      // Stop analytics updates
      if (this.analyticsUpdateInterval) {
        clearInterval(this.analyticsUpdateInterval);
        this.analyticsUpdateInterval = undefined;
      }

      // Shutdown components in parallel
      await Promise.all([
        this.metricsCollector.stop(),
        this.healthMonitor.stop(),
        this.tracingManager.shutdown()
      ]);

      this.isInitialized = false;

      logger.info('ObservabilityManager shutdown completed', {
        uptime: Date.now() - this.startTime,
        totalActiveExecutions: this.activeExecutions.size
      });

    } catch (error) {
      logger.error('Error during ObservabilityManager shutdown', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  // ============================================
  // WORKFLOW EXECUTION INSTRUMENTATION
  // ============================================

  /**
   * Instrument workflow execution start
   */
  async onWorkflowStarted(
    workflowId: UUID,
    executionId: UUID,
    _execution: WorkflowExecution,
    workflowDefinition?: any,
    workflowName?: string
  ): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    try {
      // Start distributed trace
      const traceContext = await this.tracingManager.startWorkflowTrace(
        workflowId,
        executionId,
        workflowName,
        {
          nodeCount: workflowDefinition ? Object.keys(workflowDefinition.nodes || {}).length : 0,
          startNode: workflowDefinition?.startNode
        }
      );

      // Record metrics
      this.metricsCollector.recordWorkflowStart(workflowId, executionId, workflowName);

      // Track active execution
      this.activeExecutions.set(executionId, {
        workflowId,
        workflowName,
        startTime: Date.now(),
        traceContext
      });

      // Update health monitor with execution count
      this.healthMonitor.updateExecutionCounters(
        this.getTotalExecutions(),
        this.activeExecutions.size
      );

      logger.debug('Workflow execution instrumented', {
        workflowId,
        executionId,
        workflowName,
        traceId: traceContext?.traceId
      });

    } catch (error) {
      logger.warn('Failed to instrument workflow start', {
        workflowId,
        executionId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Instrument node execution
   */
  async onNodeExecuted(
    executionId: UUID,
    nodeId: string,
    nodeType: string,
    duration: number,
    success: boolean,
    retryCount = 0,
    error?: string,
    metadata?: {
      inputSize?: number;
      outputSize?: number;
      memoryUsed?: number;
      result?: any;
    }
  ): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    try {
      const execution = this.activeExecutions.get(executionId);
      
      // Create node execution metric
      const nodeMetric: NodeExecutionMetric = {
        nodeId,
        nodeType,
        startTime: Date.now() - duration, // Approximate start time
        endTime: Date.now(),
        duration,
        status: success ? 'success' : 'failure',
        retryCount: retryCount > 0 ? retryCount : undefined,
        memoryUsed: metadata?.memoryUsed,
        inputSize: metadata?.inputSize,
        outputSize: metadata?.outputSize,
        error
      };

      // Record metrics
      this.metricsCollector.recordNodeExecution(nodeMetric, execution?.workflowName);

      // Record AI-specific metrics if applicable
      if (this.isAINode(nodeType) && metadata?.result) {
        await this.recordAINodeMetrics(nodeType, metadata.result, execution?.workflowName);
      }

      // Record error if failed
      if (!success && error) {
        this.metricsCollector.recordError({
          nodeId,
          nodeType,
          category: this.categorizeError(error),
          message: error,
          isRetryable: retryCount > 0,
          workflowName: execution?.workflowName
        });
      }

      logger.debug('Node execution instrumented', {
        executionId,
        nodeId,
        nodeType,
        duration,
        success,
        retryCount
      });

    } catch (instrumentationError) {
      logger.warn('Failed to instrument node execution', {
        executionId,
        nodeId,
        error: instrumentationError instanceof Error ? instrumentationError.message : String(instrumentationError)
      });
    }
  }

  /**
   * Instrument workflow execution completion
   */
  async onWorkflowCompleted(
    executionId: UUID,
    status: 'completed' | 'failed' | 'cancelled',
    duration: number,
    error?: string
  ): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    try {
      const execution = this.activeExecutions.get(executionId);
      
      if (execution) {
        // Record metrics
        this.metricsCollector.recordWorkflowCompletion(
          execution.workflowId,
          executionId,
          duration,
          status,
          undefined, // nodeCount - could be tracked if needed
          execution.workflowName
        );

        // Finish trace if exists
        if (execution.traceContext) {
          await this.tracingManager.finishSpan(execution.traceContext.spanId, {
            status: status === 'completed' ? 'completed' : 'failed',
            message: error || `Workflow ${status}`,
            error: error ? new Error(error) : undefined
          });
        }

        // Remove from active executions
        this.activeExecutions.delete(executionId);

        // Update health monitor
        this.healthMonitor.updateExecutionCounters(
          this.getTotalExecutions(),
          this.activeExecutions.size
        );

        // Update workflow analytics
        await this.updateWorkflowAnalytics(execution.workflowName || 'unknown', {
          status,
          duration,
          error: !!error
        });
      }

      logger.debug('Workflow completion instrumented', {
        executionId,
        status,
        duration,
        activeExecutions: this.activeExecutions.size
      });

    } catch (error) {
      logger.warn('Failed to instrument workflow completion', {
        executionId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  // ============================================
  // NODE HOOK INSTRUMENTATION (OBS-01)
  // ============================================

  /**
   * Records the start of a node execution.
   * Called by ExecutionOrchestrator's beforeNode hook.
   * Safe to call even when not initialized — no-ops silently.
   */
  async recordNodeStart(executionId: string, nodeId: string, nodeType?: string): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    try {
      const execution = this.activeExecutions.get(executionId);
      if (execution) {
        this.metricsCollector.recordNodeExecution(
          {
            nodeId,
            nodeType: nodeType ?? 'unknown',
            startTime: Date.now(),
            endTime: Date.now(),
            duration: 0,
            status: 'success', // placeholder — will be updated by recordNodeComplete
          },
          execution.workflowName
        );
      }

      logger.debug('ObservabilityManager.recordNodeStart', { executionId, nodeId, nodeType });
    } catch (err) {
      logger.warn('Failed to record node start', {
        executionId,
        nodeId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Records the completion of a node execution.
   * Called by ExecutionOrchestrator's afterNode hook.
   * Safe to call even when not initialized — no-ops silently.
   */
  async recordNodeComplete(executionId: string, nodeId: string, result?: any): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    try {
      const execution = this.activeExecutions.get(executionId);
      const success = result?.success ?? true;
      const error = result?.error as string | undefined;

      const nodeMetric: NodeExecutionMetric = {
        nodeId,
        nodeType: 'unknown', // type not available at this call site
        startTime: Date.now(),
        endTime: Date.now(),
        duration: 0,
        status: success ? 'success' : 'failure',
        error,
      };

      this.metricsCollector.recordNodeExecution(nodeMetric, execution?.workflowName);

      logger.debug('ObservabilityManager.recordNodeComplete', { executionId, nodeId, success });
    } catch (err) {
      logger.warn('Failed to record node complete', {
        executionId,
        nodeId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Records a structured security event (sandbox violation, SSRF block, tenant isolation failure).
   * Called directly by node implementations when a security boundary is breached.
   * Safe to call even when not initialized — logs the event regardless.
   */
  recordSecurityEvent(event: {
    type: 'sandbox_violation' | 'ssrf_blocked' | 'tenant_isolation_violation';
    details: Record<string, unknown>;
  }): void {
    logger.warn('Security event detected', {
      securityEventType: event.type,
      ...event.details,
    });

    if (!this.isInitialized) {
      return;
    }

    try {
      this.metricsCollector.recordError({
        nodeId: (event.details.nodeId as string) ?? 'unknown',
        nodeType: (event.details.nodeType as string) ?? 'unknown',
        category: event.type,
        message: `Security event: ${event.type}`,
        isRetryable: false,
      });
    } catch (err) {
      logger.warn('Failed to record security event in metrics', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Instrument persistence operations
   */
  async onPersistenceOperation(operation: {
    type: 'save' | 'load' | 'update' | 'delete' | 'checkpoint' | 'audit';
    duration: number;
    success: boolean;
    provider: string;
    size?: number;
  }): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    this.metricsCollector.recordPersistenceOperation(operation);
  }

  /**
   * Instrument circuit breaker events
   */
  async onCircuitBreakerEvent(
    serviceName: string,
    event: 'opened' | 'closed' | 'half_open',
    failureCount?: number
  ): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    this.metricsCollector.recordCircuitBreakerEvent(serviceName, event, failureCount);
  }

  // ============================================
  // OBSERVABILITY DATA RETRIEVAL
  // ============================================

  /**
   * Get comprehensive dashboard data
   */
  async getDashboardData(): Promise<DashboardData> {
    if (!this.isInitialized) {
      throw new Error('ObservabilityManager not initialized');
    }

    const timestamp = Date.now();

    // Get system health
    const systemHealth = this.healthMonitor.getSystemHealth();

    // Get aggregated metrics by category
    const performanceMetrics = this.metricsCollector.getAggregatedMetrics('performance');
    const businessMetrics = this.metricsCollector.getAggregatedMetrics('business');
    const resourceMetrics = this.metricsCollector.getAggregatedMetrics('resource');
    const qualityMetrics = this.metricsCollector.getAggregatedMetrics('quality');

    // Get workflow analytics
    const workflowAnalytics = Array.from(this.workflowAnalytics.values());

    // Get current alerts
    const alerts = this.healthMonitor.getAlerts(false); // Get unacknowledged alerts

    // Generate trend data (simplified implementation)
    const trends = this.generateTrendData();

    return {
      timestamp,
      system: systemHealth,
      metrics: {
        performance: performanceMetrics,
        business: businessMetrics,
        resource: resourceMetrics,
        quality: qualityMetrics
      },
      workflows: workflowAnalytics,
      alerts,
      trends
    };
  }

  /**
   * Get system health overview
   */
  getSystemHealth(): SystemHealth {
    return this.healthMonitor.getSystemHealth();
  }

  /**
   * Get tracing statistics
   */
  getTracingStats(): {
    enabled: boolean;
    totalSpans: number;
    activeSpans: number;
    completedSpans: number;
    errorSpans: number;
    samplingRate: number;
  } {
    return this.tracingManager.getTracingStats();
  }

  /**
   * Get execution performance analysis
   */
  analyzeExecutionPerformance(executionId: UUID): {
    totalDuration: number;
    nodeBreakdown: Array<{
      nodeId: string;
      nodeType: string;
      duration: number;
      status: string;
    }>;
    criticalPath: string[];
    bottlenecks: Array<{
      nodeId: string;
      nodeType: string;
      duration: number;
      percentage: number;
    }>;
  } {
    return this.tracingManager.analyzeExecutionPerformance(executionId);
  }

  /**
   * Get current metrics values
   */
  getCurrentMetrics(): { counters: Record<string, number>; gauges: Record<string, number> } {
    return this.metricsCollector.getCurrentValues();
  }

  /**
   * Get workflow analytics for a specific workflow
   */
  getWorkflowAnalytics(workflowName: string): WorkflowAnalytics | undefined {
    return this.workflowAnalytics.get(workflowName);
  }

  // ============================================
  // ALERT MANAGEMENT
  // ============================================

  /**
   * Get current alerts
   */
  getAlerts(acknowledged = false): Alert[] {
    return this.healthMonitor.getAlerts(acknowledged);
  }

  /**
   * Acknowledge an alert
   */
  acknowledgeAlert(alertId: string): boolean {
    return this.healthMonitor.acknowledgeAlert(alertId);
  }

  // ============================================
  // PRIVATE METHODS
  // ============================================

  private startAnalyticsUpdates(): void {
    // Update workflow analytics every 5 minutes
    this.analyticsUpdateInterval = setInterval(
      () => this.refreshWorkflowAnalytics(),
      5 * 60 * 1000
    );
  }

  private async refreshWorkflowAnalytics(): Promise<void> {
    try {
      // This would typically query the persistence layer for analytics
      // For now, we'll maintain analytics based on active tracking
      logger.debug('Refreshing workflow analytics', {
        workflowCount: this.workflowAnalytics.size
      });
    } catch (error) {
      logger.warn('Failed to refresh workflow analytics', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private async updateWorkflowAnalytics(
    workflowName: string, 
    execution: { status: string; duration: number; error: boolean }
  ): Promise<void> {
    let analytics = this.workflowAnalytics.get(workflowName);
    
    if (!analytics) {
      analytics = {
        workflowName,
        executions: { total: 0, successful: 0, failed: 0, active: 0 },
        performance: { avgExecutionTime: 0, p95ExecutionTime: 0, throughput: 0 },
        patterns: {
          mostUsedNodes: [],
          commonErrorPatterns: [],
          executionPaths: []
        }
      };
      this.workflowAnalytics.set(workflowName, analytics);
    }

    // Update execution counts
    analytics.executions.total++;
    if (execution.status === 'completed') {
      analytics.executions.successful++;
    } else {
      analytics.executions.failed++;
    }

    // Update performance metrics (simplified moving average)
    const currentAvg = analytics.performance.avgExecutionTime;
    const totalExecutions = analytics.executions.total;
    analytics.performance.avgExecutionTime = 
      (currentAvg * (totalExecutions - 1) + execution.duration) / totalExecutions;

    // Calculate throughput (executions per hour)
    const hourMs = 60 * 60 * 1000;
    analytics.performance.throughput = (analytics.executions.total / (Date.now() - this.startTime)) * hourMs;
  }

  private async recordAINodeMetrics(
    nodeType: string, 
    result: any, 
    workflowName?: string
  ): Promise<void> {
    // Extract AI-specific metrics from result
    const aiMetrics = this.extractAIMetrics(result);
    
    if (Object.keys(aiMetrics).length > 0) {
      this.metricsCollector.recordAIMetrics({
        nodeType,
        workflowName,
        ...aiMetrics
      });
    }
  }

  private extractAIMetrics(result: any): {
    tokenUsage?: number;
    modelCalls?: number;
    responseTime?: number;
    contextSize?: number;
  } {
    const metrics: any = {};

    // Try to extract common AI metrics from result
    if (result && typeof result === 'object') {
      if (result.tokenUsage || result.tokens_used) {
        metrics.tokenUsage = result.tokenUsage || result.tokens_used;
      }
      
      if (result.responseTime || result.response_time) {
        metrics.responseTime = result.responseTime || result.response_time;
      }

      if (result.contextSize || result.context_size) {
        metrics.contextSize = result.contextSize || result.context_size;
      }

      // Assume each successful AI call is one model call
      metrics.modelCalls = 1;
    }

    return metrics;
  }

  private isAINode(nodeType: string): boolean {
    const aiNodeTypes = ['ai_completion', 'langchain', 'openai', 'claude', 'gemini'];
    return aiNodeTypes.some(type => nodeType.toLowerCase().includes(type));
  }

  private categorizeError(error: string): string {
    const errorLower = error.toLowerCase();
    
    if (errorLower.includes('timeout') || errorLower.includes('timed out')) {
      return 'timeout';
    }
    
    if (errorLower.includes('connection') || errorLower.includes('network')) {
      return 'network';
    }
    
    if (errorLower.includes('auth') || errorLower.includes('unauthorized')) {
      return 'authentication';
    }
    
    if (errorLower.includes('rate limit') || errorLower.includes('quota')) {
      return 'rate_limit';
    }
    
    return 'unknown';
  }

  private getTotalExecutions(): number {
    // This would typically come from persistence layer
    const currentValues = this.metricsCollector.getCurrentValues();
    return currentValues.counters['workflow_executions_started_total'] || 0;
  }

  private generateTrendData() {
    // Simplified trend generation - in a real implementation, 
    // this would analyze historical metrics
    return [];
  }

  /**
   * Health check for the observability system itself
   */
  async healthCheck(): Promise<{
    healthy: boolean;
    components: {
      metrics: boolean;
      health: boolean;
      tracing: boolean;
    };
    uptime: number;
  }> {
    const systemHealth = this.healthMonitor.getSystemHealth();
    const tracingStats = this.tracingManager.getTracingStats();

    return {
      healthy: this.isInitialized && systemHealth.overall !== 'critical',
      components: {
        metrics: true, // MetricsCollector doesn't have a specific health check
        health: systemHealth.overall !== 'critical',
        tracing: tracingStats.enabled
      },
      uptime: Date.now() - this.startTime
    };
  }
}

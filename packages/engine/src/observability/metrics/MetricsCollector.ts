/**
 * MetricsCollector - AI-Native Metrics Collection System
 * 
 * Core component for collecting, aggregating, and managing workflow execution metrics.
 * Designed specifically for AI-generated workflow patterns and performance analysis.
 * 
 * Key principles from VISION.md:
 * - AI-Native: Optimized for dynamic AI workflow metrics collection
 * - Service Agnostic: Universal metrics that work with any monitoring backend
 * - Deterministic: Each metric is explainable and consistently measured
 * - Composable: Universal collection patterns across all workflow components
 */

import { logger } from '../../utils/logger';
import { 
  Metric, 
  MetricCategory, 
  AggregatedMetric,
  MetricsConfig,
  NodeExecutionMetric
} from '../../types/observability';
import { UUID } from '../../types/common';

/**
 * AI-Native MetricsCollector for workflow execution analysis
 * 
 * Collects and processes metrics specifically designed for:
 * - AI workflow pattern recognition
 * - Performance optimization insights
 * - Resource utilization analysis
 * - Error pattern identification
 * - Business intelligence for AI operations
 */
export class MetricsCollector {
  private metrics: Map<string, Metric[]> = new Map();
  private aggregatedMetrics: Map<string, AggregatedMetric> = new Map();
  private collectionInterval?: NodeJS.Timeout;
  private aggregationInterval?: NodeJS.Timeout;
  private isRunning = false;
  private startTime = Date.now();

  // In-memory counters for real-time metrics
  private counters = new Map<string, number>();
  private gauges = new Map<string, number>();
  private histograms = new Map<string, number[]>();

  constructor(private config: MetricsConfig) {
    logger.info('MetricsCollector initialized', {
      enabled: config.enabled,
      collectInterval: config.collectInterval,
      categories: config.enabledCategories.length,
      exporters: config.exporters.length
    });
  }

  /**
   * Start metrics collection with configured intervals
   */
  async start(): Promise<void> {
    if (!this.config.enabled || this.isRunning) {
      return;
    }

    this.isRunning = true;
    this.startTime = Date.now();

    // Start collection interval for system metrics
    this.collectionInterval = setInterval(
      () => this.collectSystemMetrics(),
      this.config.collectInterval
    );

    // Start aggregation interval for dashboard metrics
    this.aggregationInterval = setInterval(
      () => this.aggregateMetrics(),
      this.config.aggregationWindow
    );

    logger.info('MetricsCollector started', {
      collectInterval: this.config.collectInterval,
      aggregationWindow: this.config.aggregationWindow
    });
  }

  /**
   * Stop metrics collection and clean up resources
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    this.isRunning = false;

    if (this.collectionInterval) {
      clearInterval(this.collectionInterval);
      this.collectionInterval = undefined;
    }

    if (this.aggregationInterval) {
      clearInterval(this.aggregationInterval);
      this.aggregationInterval = undefined;
    }

    logger.info('MetricsCollector stopped', {
      totalMetrics: this.getTotalMetricsCount(),
      uptime: Date.now() - this.startTime
    });
  }

  // ============================================
  // WORKFLOW EXECUTION METRICS
  // ============================================

  /**
   * Record workflow execution start metrics
   */
  recordWorkflowStart(workflowId: UUID, _executionId: UUID, workflowName?: string): void {
    if (!this.isEnabled('business')) return;

    this.recordMetric({
      name: 'workflow_executions_started_total',
      type: 'counter',
      category: 'business',
      value: 1,
      timestamp: Date.now(),
      labels: {
        workflow_id: workflowId,
        workflow_name: workflowName || 'unknown'
      },
      description: 'Total number of workflow executions started'
    });

    this.incrementCounter('workflow_executions_started_total');
    this.setGauge('active_workflow_executions', this.getGauge('active_workflow_executions') + 1);
  }

  /**
   * Record workflow execution completion metrics
   */
  recordWorkflowCompletion(
    workflowId: UUID, 
    _executionId: UUID, 
    duration: number,
    status: 'completed' | 'failed' | 'cancelled',
    nodeCount?: number,
    workflowName?: string
  ): void {
    const timestamp = Date.now();

    // Business metrics
    if (this.isEnabled('business')) {
      this.recordMetric({
        name: 'workflow_executions_completed_total',
        type: 'counter',
        category: 'business',
        value: 1,
        timestamp,
        labels: {
          workflow_id: workflowId,
          workflow_name: workflowName || 'unknown',
          status
        },
        description: 'Total number of workflow executions completed'
      });

      this.incrementCounter(`workflow_executions_${status}_total`);
    }

    // Performance metrics
    if (this.isEnabled('performance')) {
      this.recordMetric({
        name: 'workflow_execution_duration_ms',
        type: 'histogram',
        category: 'performance',
        value: duration,
        timestamp,
        labels: {
          workflow_id: workflowId,
          workflow_name: workflowName || 'unknown',
          status
        },
        unit: 'milliseconds',
        description: 'Workflow execution duration in milliseconds'
      });

      this.addToHistogram('workflow_execution_duration_ms', duration);

      if (nodeCount) {
        this.recordMetric({
          name: 'workflow_node_count',
          type: 'gauge',
          category: 'workflow',
          value: nodeCount,
          timestamp,
          labels: {
            workflow_id: workflowId,
            workflow_name: workflowName || 'unknown'
          },
          description: 'Number of nodes in executed workflow'
        });
      }
    }

    // Update active executions gauge
    this.setGauge('active_workflow_executions', Math.max(0, this.getGauge('active_workflow_executions') - 1));
  }

  /**
   * Record node execution metrics for AI pattern analysis
   */
  recordNodeExecution(nodeMetric: NodeExecutionMetric, workflowName?: string): void {
    const timestamp = Date.now();

    // Performance metrics
    if (this.isEnabled('performance')) {
      this.recordMetric({
        name: 'node_execution_duration_ms',
        type: 'histogram',
        category: 'performance',
        value: nodeMetric.duration,
        timestamp,
        labels: {
          node_id: nodeMetric.nodeId,
          node_type: nodeMetric.nodeType,
          status: nodeMetric.status,
          workflow_name: workflowName || 'unknown'
        },
        unit: 'milliseconds',
        description: 'Node execution duration in milliseconds'
      });

      this.addToHistogram(`node_execution_duration_${nodeMetric.nodeType}`, nodeMetric.duration);
    }

    // Business/workflow pattern metrics
    if (this.isEnabled('workflow')) {
      this.recordMetric({
        name: 'node_executions_total',
        type: 'counter',
        category: 'workflow',
        value: 1,
        timestamp,
        labels: {
          node_type: nodeMetric.nodeType,
          status: nodeMetric.status,
          workflow_name: workflowName || 'unknown'
        },
        description: 'Total number of node executions by type and status'
      });

      this.incrementCounter(`node_executions_${nodeMetric.nodeType}_${nodeMetric.status}`);

      // Track retry patterns for AI analysis
      if (nodeMetric.retryCount && nodeMetric.retryCount > 0) {
        this.recordMetric({
          name: 'node_retry_count',
          type: 'histogram',
          category: 'quality',
          value: nodeMetric.retryCount,
          timestamp,
          labels: {
            node_type: nodeMetric.nodeType,
            workflow_name: workflowName || 'unknown'
          },
          description: 'Number of retries per node execution'
        });

        this.addToHistogram(`node_retries_${nodeMetric.nodeType}`, nodeMetric.retryCount);
      }
    }

    // Resource metrics
    if (this.isEnabled('resource') && nodeMetric.memoryUsed) {
      this.recordMetric({
        name: 'node_memory_usage_bytes',
        type: 'gauge',
        category: 'resource',
        value: nodeMetric.memoryUsed,
        timestamp,
        labels: {
          node_type: nodeMetric.nodeType,
          workflow_name: workflowName || 'unknown'
        },
        unit: 'bytes',
        description: 'Memory usage during node execution'
      });
    }

    // Data flow metrics for AI workflows
    if (this.isEnabled('workflow')) {
      if (nodeMetric.inputSize) {
        this.recordMetric({
          name: 'node_input_size_bytes',
          type: 'histogram',
          category: 'workflow',
          value: nodeMetric.inputSize,
          timestamp,
          labels: {
            node_type: nodeMetric.nodeType,
            workflow_name: workflowName || 'unknown'
          },
          unit: 'bytes',
          description: 'Input data size for node execution'
        });
      }

      if (nodeMetric.outputSize) {
        this.recordMetric({
          name: 'node_output_size_bytes',
          type: 'histogram',
          category: 'workflow',
          value: nodeMetric.outputSize,
          timestamp,
          labels: {
            node_type: nodeMetric.nodeType,
            workflow_name: workflowName || 'unknown'
          },
          unit: 'bytes',
          description: 'Output data size from node execution'
        });
      }
    }
  }

  /**
   * Record AI-specific metrics (token usage, model calls, etc.)
   */
  recordAIMetrics(metrics: {
    nodeType: string;
    tokenUsage?: number;
    modelCalls?: number;
    responseTime?: number;
    contextSize?: number;
    workflowName?: string;
  }): void {
    if (!this.isEnabled('workflow')) return;

    const timestamp = Date.now();
    const labels = {
      node_type: metrics.nodeType,
      workflow_name: metrics.workflowName || 'unknown'
    };

    if (metrics.tokenUsage) {
      this.recordMetric({
        name: 'ai_token_usage_total',
        type: 'counter',
        category: 'workflow',
        value: metrics.tokenUsage,
        timestamp,
        labels,
        unit: 'tokens',
        description: 'Total AI tokens consumed'
      });

      this.incrementCounter('ai_token_usage_total', metrics.tokenUsage);
    }

    if (metrics.modelCalls) {
      this.recordMetric({
        name: 'ai_model_calls_total',
        type: 'counter',
        category: 'workflow',
        value: metrics.modelCalls,
        timestamp,
        labels,
        description: 'Total AI model API calls'
      });

      this.incrementCounter('ai_model_calls_total', metrics.modelCalls);
    }

    if (metrics.responseTime) {
      this.recordMetric({
        name: 'ai_response_duration_ms',
        type: 'histogram',
        category: 'performance',
        value: metrics.responseTime,
        timestamp,
        labels,
        unit: 'milliseconds',
        description: 'AI model response time in milliseconds'
      });

      this.addToHistogram('ai_response_duration_ms', metrics.responseTime);
    }

    if (metrics.contextSize) {
      this.recordMetric({
        name: 'ai_context_size_bytes',
        type: 'gauge',
        category: 'workflow',
        value: metrics.contextSize,
        timestamp,
        labels,
        unit: 'bytes',
        description: 'AI context size in bytes'
      });
    }
  }

  // ============================================
  // RESILIENCE & ERROR METRICS
  // ============================================

  /**
   * Record circuit breaker state changes
   */
  recordCircuitBreakerEvent(serviceName: string, event: 'opened' | 'closed' | 'half_open', failureCount?: number): void {
    if (!this.isEnabled('quality')) return;

    this.recordMetric({
      name: 'circuit_breaker_state_changes_total',
      type: 'counter',
      category: 'quality',
      value: 1,
      timestamp: Date.now(),
      labels: {
        service: serviceName,
        event,
        failure_count: failureCount?.toString() || '0'
      },
      description: 'Circuit breaker state change events'
    });

    this.incrementCounter(`circuit_breaker_${event}_total`);
  }

  /**
   * Record error metrics with categorization
   */
  recordError(error: {
    nodeId?: string;
    nodeType?: string;
    category: string;
    message: string;
    isRetryable: boolean;
    workflowName?: string;
  }): void {
    if (!this.isEnabled('quality')) return;

    const timestamp = Date.now();
    const labels = {
      node_type: error.nodeType || 'unknown',
      error_category: error.category,
      retryable: error.isRetryable.toString(),
      workflow_name: error.workflowName || 'unknown'
    };

    this.recordMetric({
      name: 'workflow_errors_total',
      type: 'counter',
      category: 'quality',
      value: 1,
      timestamp,
      labels,
      description: 'Total number of workflow errors by category'
    });

    this.incrementCounter(`errors_${error.category}_total`);
    this.incrementCounter('workflow_errors_total');
  }

  // ============================================
  // PERSISTENCE METRICS
  // ============================================

  /**
   * Record persistence operation metrics
   */
  recordPersistenceOperation(operation: {
    type: 'save' | 'load' | 'update' | 'delete' | 'checkpoint' | 'audit';
    duration: number;
    success: boolean;
    provider: string;
    size?: number;
  }): void {
    if (!this.isEnabled('persistence')) return;

    const timestamp = Date.now();
    const labels = {
      operation: operation.type,
      provider: operation.provider,
      status: operation.success ? 'success' : 'failure'
    };

    this.recordMetric({
      name: 'persistence_operations_total',
      type: 'counter',
      category: 'persistence',
      value: 1,
      timestamp,
      labels,
      description: 'Total persistence operations'
    });

    this.recordMetric({
      name: 'persistence_operation_duration_ms',
      type: 'histogram',
      category: 'persistence',
      value: operation.duration,
      timestamp,
      labels,
      unit: 'milliseconds',
      description: 'Persistence operation duration'
    });

    this.incrementCounter(`persistence_${operation.type}_${labels.status}_total`);
    this.addToHistogram('persistence_operation_duration_ms', operation.duration);

    if (operation.size) {
      this.recordMetric({
        name: 'persistence_data_size_bytes',
        type: 'histogram',
        category: 'persistence',
        value: operation.size,
        timestamp,
        labels,
        unit: 'bytes',
        description: 'Size of persisted data'
      });
    }
  }

  // ============================================
  // SYSTEM METRICS COLLECTION
  // ============================================

  /**
   * Collect system-level metrics (memory, CPU, etc.)
   */
  private collectSystemMetrics(): void {
    if (!this.isEnabled('resource')) return;

    const timestamp = Date.now();
    const memUsage = process.memoryUsage();

    // Memory metrics
    this.recordMetric({
      name: 'process_memory_rss_bytes',
      type: 'gauge',
      category: 'resource',
      value: memUsage.rss,
      timestamp,
      labels: { process: 'workflow-engine' },
      unit: 'bytes',
      description: 'Resident Set Size memory usage'
    });

    this.recordMetric({
      name: 'process_memory_heap_used_bytes',
      type: 'gauge',
      category: 'resource',
      value: memUsage.heapUsed,
      timestamp,
      labels: { process: 'workflow-engine' },
      unit: 'bytes',
      description: 'Heap memory used'
    });

    this.recordMetric({
      name: 'process_memory_heap_total_bytes',
      type: 'gauge',
      category: 'resource',
      value: memUsage.heapTotal,
      timestamp,
      labels: { process: 'workflow-engine' },
      unit: 'bytes',
      description: 'Total heap memory allocated'
    });

    // Update gauges
    this.setGauge('process_memory_rss_bytes', memUsage.rss);
    this.setGauge('process_memory_heap_used_bytes', memUsage.heapUsed);

    // Process uptime
    this.recordMetric({
      name: 'process_uptime_seconds',
      type: 'gauge',
      category: 'resource',
      value: process.uptime(),
      timestamp,
      labels: { process: 'workflow-engine' },
      unit: 'seconds',
      description: 'Process uptime in seconds'
    });
  }

  // ============================================
  // METRIC AGGREGATION & ANALYSIS
  // ============================================

  /**
   * Aggregate metrics for dashboard display
   */
  private aggregateMetrics(): void {
    const now = Date.now();
    const windowStart = now - this.config.aggregationWindow;

    for (const [metricName, metricList] of this.metrics.entries()) {
      const recentMetrics = metricList.filter(m => m.timestamp >= windowStart);
      
      if (recentMetrics.length === 0) continue;

      const values = recentMetrics.map(m => m.value);
      const category = recentMetrics[0].category;

      const aggregated: AggregatedMetric = {
        name: metricName,
        category,
        current: values[values.length - 1] || 0,
        average: values.reduce((sum, val) => sum + val, 0) / values.length,
        min: Math.min(...values),
        max: Math.max(...values),
        count: values.length,
        trend: this.calculateTrend(values),
        unit: recentMetrics[0].unit
      };

      // Calculate percentiles for histograms
      if (recentMetrics[0].type === 'histogram') {
        const sortedValues = [...values].sort((a, b) => a - b);
        aggregated.percentiles = {
          p50: this.calculatePercentile(sortedValues, 50),
          p95: this.calculatePercentile(sortedValues, 95),
          p99: this.calculatePercentile(sortedValues, 99)
        };
      }

      this.aggregatedMetrics.set(metricName, aggregated);
    }

    logger.debug('Metrics aggregated', {
      metricsProcessed: this.metrics.size,
      aggregatedMetrics: this.aggregatedMetrics.size,
      windowSize: this.config.aggregationWindow
    });
  }

  // ============================================
  // CORE METRIC OPERATIONS
  // ============================================

  /**
   * Record a single metric
   */
  recordMetric(metric: Metric): void {
    if (!this.config.enabled || !this.isEnabled(metric.category)) {
      return;
    }

    // Store metric in time-series collection
    if (!this.metrics.has(metric.name)) {
      this.metrics.set(metric.name, []);
    }

    const metricList = this.metrics.get(metric.name)!;
    metricList.push(metric);

    // Maintain retention period
    const cutoffTime = Date.now() - this.config.retentionPeriod;
    const filteredMetrics = metricList.filter(m => m.timestamp >= cutoffTime);
    this.metrics.set(metric.name, filteredMetrics);

    logger.debug('Metric recorded', {
      name: metric.name,
      category: metric.category,
      value: metric.value,
      labels: metric.labels
    });
  }

  /**
   * Get current aggregated metrics
   */
  getAggregatedMetrics(category?: MetricCategory): AggregatedMetric[] {
    const metrics = Array.from(this.aggregatedMetrics.values());
    return category ? metrics.filter(m => m.category === category) : metrics;
  }

  /**
   * Get raw metrics for a specific time range
   */
  getMetrics(
    metricName?: string, 
    timeRange?: { start: number; end: number },
    category?: MetricCategory
  ): Metric[] {
    let results: Metric[] = [];

    if (metricName) {
      results = this.metrics.get(metricName) || [];
    } else {
      results = Array.from(this.metrics.values()).flat();
    }

    if (category) {
      results = results.filter(m => m.category === category);
    }

    if (timeRange) {
      results = results.filter(m => 
        m.timestamp >= timeRange.start && 
        m.timestamp <= timeRange.end
      );
    }

    return results;
  }

  /**
   * Get current counter and gauge values for real-time monitoring
   */
  getCurrentValues(): { counters: Record<string, number>; gauges: Record<string, number> } {
    return {
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges)
    };
  }

  // ============================================
  // UTILITY METHODS
  // ============================================

  private isEnabled(category: MetricCategory): boolean {
    return this.config.enabled && this.config.enabledCategories.includes(category);
  }

  private incrementCounter(name: string, value = 1): void {
    this.counters.set(name, (this.counters.get(name) || 0) + value);
  }

  private setGauge(name: string, value: number): void {
    this.gauges.set(name, value);
  }

  private getGauge(name: string): number {
    return this.gauges.get(name) || 0;
  }

  private addToHistogram(name: string, value: number): void {
    if (!this.histograms.has(name)) {
      this.histograms.set(name, []);
    }
    this.histograms.get(name)!.push(value);

    // Keep only recent values for memory management
    const values = this.histograms.get(name)!;
    if (values.length > 1000) {
      this.histograms.set(name, values.slice(-500)); // Keep last 500 values
    }
  }

  private calculateTrend(values: number[]): 'increasing' | 'decreasing' | 'stable' {
    if (values.length < 2) return 'stable';

    const first = values.slice(0, Math.floor(values.length / 2));
    const second = values.slice(Math.floor(values.length / 2));

    const firstAvg = first.reduce((sum, val) => sum + val, 0) / first.length;
    const secondAvg = second.reduce((sum, val) => sum + val, 0) / second.length;

    const changePercent = Math.abs((secondAvg - firstAvg) / firstAvg) * 100;

    if (changePercent < 5) return 'stable';
    return secondAvg > firstAvg ? 'increasing' : 'decreasing';
  }

  private calculatePercentile(sortedValues: number[], percentile: number): number {
    if (sortedValues.length === 0) return 0;
    
    const index = Math.ceil((percentile / 100) * sortedValues.length) - 1;
    return sortedValues[Math.max(0, Math.min(index, sortedValues.length - 1))];
  }

  private getTotalMetricsCount(): number {
    return Array.from(this.metrics.values()).reduce((total, list) => total + list.length, 0);
  }
}

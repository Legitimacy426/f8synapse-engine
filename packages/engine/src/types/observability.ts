/**
 * Advanced Observability Types for AI-Native Workflow Engine
 * 
 * Defines types for comprehensive monitoring, metrics, and tracing
 * designed specifically for AI-generated workflow execution patterns.
 * 
 * Key principles from VISION.md:
 * - Service Agnostic: Universal metrics that work with any monitoring backend
 * - AI-Native: Metrics optimized for AI workflow analysis and pattern recognition
 * - Deterministic: Each metric is explainable and consistently measurable
 * - Composable: Universal observability patterns across all components
 */

import { UUID } from './common';

// ============================================
// METRICS COLLECTION SYSTEM
// ============================================

/**
 * Core metric types for AI workflow analysis
 */
export type MetricType = 
  | 'counter'      // Cumulative values (executions count, errors count)
  | 'gauge'        // Point-in-time values (active executions, queue depth)
  | 'histogram'    // Distribution of values (execution time, payload size)
  | 'summary';     // Statistical summaries (percentiles, quantiles)

/**
 * Metric categories for AI-native workflow analysis
 */
export type MetricCategory =
  | 'performance'   // Execution time, throughput, latency
  | 'business'      // Success rates, completion rates, node usage
  | 'resource'      // Memory, CPU, storage, network usage
  | 'quality'       // Error rates, retry rates, circuit breaker stats
  | 'workflow'      // AI-specific workflow patterns and behaviors
  | 'persistence';  // Storage operations, checkpoint creation

/**
 * Metric data structure optimized for time-series analysis
 */
export interface Metric {
  name: string;
  type: MetricType;
  category: MetricCategory;
  value: number;
  timestamp: number;
  labels: Record<string, string>;
  unit?: string;
  description?: string;
}

/**
 * Aggregated metric for dashboard display and alerting
 */
export interface AggregatedMetric {
  name: string;
  category: MetricCategory;
  current: number;
  average: number;
  min: number;
  max: number;
  count: number;
  percentiles?: {
    p50: number;
    p95: number;
    p99: number;
  };
  trend: 'increasing' | 'decreasing' | 'stable';
  unit?: string;
}

/**
 * Metrics collection configuration
 */
export interface MetricsConfig {
  enabled: boolean;
  collectInterval: number; // milliseconds
  retentionPeriod: number; // milliseconds
  aggregationWindow: number; // milliseconds
  enabledCategories: MetricCategory[];
  customMetrics?: CustomMetricDefinition[];
  exporters: MetricExporterConfig[];
}

/**
 * Custom metric definition for AI workflow patterns
 */
export interface CustomMetricDefinition {
  name: string;
  type: MetricType;
  category: MetricCategory;
  description: string;
  unit?: string;
  labels: string[];
}

/**
 * Metric exporter configuration (Prometheus, DataDog, etc.)
 */
export interface MetricExporterConfig {
  type: 'prometheus' | 'datadog' | 'cloudwatch' | 'console';
  endpoint?: string;
  apiKey?: string;
  interval?: number;
  enabled: boolean;
}

// ============================================
// DISTRIBUTED TRACING SYSTEM
// ============================================

/**
 * Tracing configuration using OpenTelemetry standards
 */
export interface TracingConfig {
  enabled: boolean;
  serviceName: string;
  serviceVersion: string;
  environment: string;
  samplingRate: number; // 0.0 to 1.0
  exporters: TraceExporterConfig[];
  enableAutoInstrumentation: boolean;
}

/**
 * Trace exporter configuration (Jaeger, Zipkin, etc.)
 */
export interface TraceExporterConfig {
  type: 'jaeger' | 'zipkin' | 'otlp' | 'console';
  endpoint?: string;
  headers?: Record<string, string>;
  enabled: boolean;
}

/**
 * Workflow execution span context for distributed tracing
 */
export interface WorkflowSpanContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  workflowId: UUID;
  executionId: UUID;
  nodeId?: string;
  nodeType?: string;
  startTime: number;
  endTime?: number;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  tags: Record<string, string | number | boolean>;
  logs: SpanLog[];
}

/**
 * Span log entry for detailed execution tracking
 */
export interface SpanLog {
  timestamp: number;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  fields?: Record<string, any>;
}

// ============================================
// HEALTH MONITORING SYSTEM
// ============================================

/**
 * Health check status levels
 */
export type HealthStatus = 'healthy' | 'warning' | 'critical' | 'unknown';

/**
 * Component health check result
 */
export interface HealthCheckResult {
  name: string;
  status: HealthStatus;
  message: string;
  timestamp: number;
  duration: number; // milliseconds
  metadata?: Record<string, any>;
}

/**
 * System health overview
 */
export interface SystemHealth {
  overall: HealthStatus;
  timestamp: number;
  components: HealthCheckResult[];
  metrics: {
    uptime: number;
    totalExecutions: number;
    activeExecutions: number;
    errorRate: number;
    avgResponseTime: number;
  };
}

/**
 * Health monitoring configuration
 */
export interface HealthConfig {
  enabled: boolean;
  checkInterval: number; // milliseconds
  timeout: number; // milliseconds per check
  retryAttempts: number;
  alertThresholds: {
    errorRate: number; // percentage
    responseTime: number; // milliseconds
    memoryUsage: number; // percentage
    diskUsage: number; // percentage
  };
  checks: HealthCheckConfig[];
}

/**
 * Individual health check configuration
 */
export interface HealthCheckConfig {
  name: string;
  type: 'storage' | 'memory' | 'cpu' | 'network' | 'custom';
  enabled: boolean;
  interval: number; // milliseconds
  timeout: number; // milliseconds
  warningThreshold?: number;
  criticalThreshold?: number;
  customCheck?: () => Promise<HealthCheckResult>;
}

// ============================================
// OBSERVABILITY DASHBOARD DATA
// ============================================

/**
 * Real-time dashboard data structure
 */
export interface DashboardData {
  timestamp: number;
  system: SystemHealth;
  metrics: {
    performance: AggregatedMetric[];
    business: AggregatedMetric[];
    resource: AggregatedMetric[];
    quality: AggregatedMetric[];
  };
  workflows: WorkflowAnalytics[];
  alerts: Alert[];
  trends: TrendData[];
}

/**
 * AI workflow pattern analytics
 */
export interface WorkflowAnalytics {
  workflowName: string;
  executions: {
    total: number;
    successful: number;
    failed: number;
    active: number;
  };
  performance: {
    avgExecutionTime: number;
    p95ExecutionTime: number;
    throughput: number; // executions per hour
  };
  patterns: {
    mostUsedNodes: Array<{ nodeType: string; count: number }>;
    commonErrorPatterns: Array<{ pattern: string; count: number }>;
    executionPaths: Array<{ path: string; frequency: number }>;
  };
  aiMetrics?: {
    tokenUsage: number;
    modelCalls: number;
    avgResponseTime: number;
    contextSize: number;
  };
}

/**
 * Alert definition for monitoring
 */
export interface Alert {
  id: string;
  level: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  timestamp: number;
  category: MetricCategory;
  acknowledged: boolean;
  metadata?: Record<string, any>;
}

/**
 * Trend data for time-series analysis
 */
export interface TrendData {
  metric: string;
  category: MetricCategory;
  timeRange: {
    start: number;
    end: number;
    interval: number; // milliseconds between data points
  };
  dataPoints: Array<{
    timestamp: number;
    value: number;
    labels?: Record<string, string>;
  }>;
  trend: 'increasing' | 'decreasing' | 'stable';
  changeRate?: number; // percentage change
}

// ============================================
// OBSERVABILITY MANAGER INTERFACES
// ============================================

/**
 * Main observability configuration
 */
export interface ObservabilityConfig {
  enabled: boolean;
  environment: string;
  serviceName: string;
  serviceVersion: string;
  metrics: MetricsConfig;
  tracing: TracingConfig;
  health: HealthConfig;
  dashboard: DashboardConfig;
}

/**
 * Dashboard configuration
 */
export interface DashboardConfig {
  enabled: boolean;
  updateInterval: number; // milliseconds
  retentionPeriod: number; // milliseconds
  enableRealTimeUpdates: boolean;
  customWidgets?: DashboardWidget[];
}

/**
 * Custom dashboard widget definition
 */
export interface DashboardWidget {
  id: string;
  type: 'chart' | 'metric' | 'table' | 'alert';
  title: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  dataSource: string;
  config: Record<string, any>;
}

// ============================================
// INSTRUMENTATION INTERFACES
// ============================================

/**
 * Instrumentation context for workflow execution
 */
export interface InstrumentationContext {
  workflowId: UUID;
  executionId: UUID;
  nodeId?: string;
  nodeType?: string;
  parentSpan?: WorkflowSpanContext;
  startTime: number;
  metadata: Record<string, any>;
}

/**
 * Execution metrics collected during workflow runs
 */
export interface ExecutionMetrics {
  executionId: UUID;
  workflowId: UUID;
  startTime: number;
  endTime?: number;
  duration?: number;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  nodeExecutions: NodeExecutionMetric[];
  resourceUsage: ResourceMetrics;
  errorSummary?: ErrorMetrics;
}

/**
 * Node-level execution metrics
 */
export interface NodeExecutionMetric {
  nodeId: string;
  nodeType: string;
  startTime: number;
  endTime: number;
  duration: number;
  status: 'success' | 'failure' | 'timeout' | 'cancelled';
  retryCount?: number;
  memoryUsed?: number;
  inputSize?: number;
  outputSize?: number;
  error?: string;
}

/**
 * Resource usage metrics
 */
export interface ResourceMetrics {
  memoryUsage: {
    current: number;
    peak: number;
    average: number;
  };
  cpuUsage: {
    average: number;
    peak: number;
  };
  networkIO: {
    bytesIn: number;
    bytesOut: number;
    requestCount: number;
  };
  storageIO: {
    bytesRead: number;
    bytesWritten: number;
    operationCount: number;
  };
}

/**
 * Error analysis metrics
 */
export interface ErrorMetrics {
  totalErrors: number;
  errorsByCategory: Record<string, number>;
  errorsByNodeType: Record<string, number>;
  retryMetrics: {
    totalRetries: number;
    avgRetriesPerFailure: number;
    retrySuccessRate: number;
  };
  circuitBreakerEvents: number;
  timeoutErrors: number;
}

// ============================================
// SERVICE PROVIDER INTERFACES
// ============================================

/**
 * Generic observability provider interface for service-agnostic design
 */
export interface IObservabilityProvider {
  readonly name: string;
  readonly type: 'metrics' | 'tracing' | 'logging' | 'all-in-one';
  
  initialize(config: Record<string, any>): Promise<void>;
  isEnabled(): boolean;
  
  // Metrics
  recordMetric?(metric: Metric): Promise<void>;
  queryMetrics?(query: string, timeRange?: { start: number; end: number }): Promise<Metric[]>;
  
  // Tracing  
  createSpan?(name: string, context?: InstrumentationContext): Promise<WorkflowSpanContext>;
  finishSpan?(spanContext: WorkflowSpanContext): Promise<void>;
  
  // Health
  healthCheck?(): Promise<HealthCheckResult>;
  
  shutdown(): Promise<void>;
}

/**
 * Monitoring backend integration (Prometheus, Grafana, etc.)
 */
export interface IMonitoringBackend {
  readonly name: string;
  readonly endpoints: {
    metrics?: string;
    alerts?: string;
    dashboards?: string;
  };
  
  connect(config: Record<string, any>): Promise<void>;
  disconnect(): Promise<void>;
  
  exportMetrics(metrics: Metric[]): Promise<void>;
  createAlert(alert: Alert): Promise<void>;
  updateDashboard(dashboard: DashboardData): Promise<void>;
  
  isConnected(): boolean;
  getStatus(): HealthCheckResult;
}

/**
 * Default observability configurations for different environments
 */
export const DEFAULT_OBSERVABILITY_CONFIGS = {
  DEVELOPMENT: {
    enabled: true,
    environment: 'development',
    serviceName: 'autonomous-engine',
    serviceVersion: '1.0.0',
    metrics: {
      enabled: true,
      collectInterval: 5000,
      retentionPeriod: 3600000, // 1 hour
      aggregationWindow: 60000, // 1 minute
      enabledCategories: ['performance', 'business', 'resource', 'quality', 'workflow', 'persistence'] as MetricCategory[],
      exporters: [{ type: 'console' as const, enabled: true }]
    },
    tracing: {
      enabled: true,
      serviceName: 'autonomous-engine-dev',
      serviceVersion: '1.0.0',
      environment: 'development',
      samplingRate: 1.0,
      exporters: [{ type: 'console' as const, enabled: true }],
      enableAutoInstrumentation: true
    },
    health: {
      enabled: true,
      checkInterval: 30000,
      timeout: 5000,
      retryAttempts: 3,
      alertThresholds: {
        errorRate: 10,
        responseTime: 5000,
        memoryUsage: 80,
        diskUsage: 90
      },
      checks: [
        { name: 'memory', type: 'memory' as const, enabled: true, interval: 30000, timeout: 1000 },
        { name: 'storage', type: 'storage' as const, enabled: true, interval: 60000, timeout: 5000 }
      ]
    },
    dashboard: {
      enabled: true,
      updateInterval: 5000,
      retentionPeriod: 3600000,
      enableRealTimeUpdates: true
    }
  } as ObservabilityConfig,

  PRODUCTION: {
    enabled: true,
    environment: 'production',
    serviceName: 'autonomous-engine',
    serviceVersion: '1.0.0',
    metrics: {
      enabled: true,
      collectInterval: 15000,
      retentionPeriod: 604800000, // 7 days
      aggregationWindow: 300000, // 5 minutes
      enabledCategories: ['performance', 'business', 'resource', 'quality', 'workflow'] as MetricCategory[],
      exporters: [
        { type: 'prometheus' as const, endpoint: '/metrics', enabled: true },
        { type: 'console' as const, enabled: false }
      ]
    },
    tracing: {
      enabled: true,
      serviceName: 'autonomous-engine-prod',
      serviceVersion: '1.0.0',
      environment: 'production',
      samplingRate: 0.1, // Sample 10% of traces in production
      exporters: [
        { type: 'jaeger' as const, endpoint: 'http://jaeger:14268/api/traces', enabled: true }
      ],
      enableAutoInstrumentation: false
    },
    health: {
      enabled: true,
      checkInterval: 60000,
      timeout: 10000,
      retryAttempts: 3,
      alertThresholds: {
        errorRate: 5,
        responseTime: 10000,
        memoryUsage: 85,
        diskUsage: 95
      },
      checks: [
        { name: 'memory', type: 'memory' as const, enabled: true, interval: 60000, timeout: 5000 },
        { name: 'storage', type: 'storage' as const, enabled: true, interval: 120000, timeout: 10000 },
        { name: 'cpu', type: 'cpu' as const, enabled: true, interval: 60000, timeout: 5000 }
      ]
    },
    dashboard: {
      enabled: true,
      updateInterval: 30000,
      retentionPeriod: 604800000,
      enableRealTimeUpdates: false
    }
  } as ObservabilityConfig
};

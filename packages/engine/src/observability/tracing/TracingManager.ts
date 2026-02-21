/**
 * TracingManager - AI-Native Distributed Tracing System
 * 
 * OpenTelemetry-based distributed tracing for workflow execution analysis.
 * Designed specifically for AI-generated workflows with intelligent span creation
 * and context propagation across node boundaries.
 * 
 * Key principles from VISION.md:
 * - Service Agnostic: Universal tracing that works with any tracing backend
 * - AI-Native: Tracing patterns optimized for AI workflow execution analysis
 * - Deterministic: Each span is explainable and provides actionable insights
 * - Composable: Universal tracing patterns across all workflow components
 */

import { logger } from '../../utils/logger';
import {
  TracingConfig
} from '../../types/observability';
import { UUID } from '../../types/common';

/**
 * Workflow-specific span context for tracing
 */
interface WorkflowSpanContext {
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
 * Span log entry
 */
interface SpanLog {
  timestamp: number;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  fields?: Record<string, any>;
}

/**
 * Span status for OpenTelemetry compatibility
 */
export enum SpanStatus {
  UNSET = 'UNSET',
  OK = 'OK',
  ERROR = 'ERROR'
}

/**
 * Span kind for different types of operations
 */
export enum SpanKind {
  INTERNAL = 'INTERNAL',
  SERVER = 'SERVER',
  CLIENT = 'CLIENT',
  PRODUCER = 'PRODUCER',
  CONSUMER = 'CONSUMER'
}

/**
 * AI-Native TracingManager for distributed workflow execution tracing
 * 
 * Provides intelligent tracing for:
 * - Complete workflow execution traces
 * - Node-level execution spans with context
 * - AI model interaction tracing
 * - Error propagation across workflow boundaries
 * - Performance bottleneck identification
 * - Cross-service workflow correlation
 */
export class TracingManager {
  private isEnabled = false;
  private activeSpans = new Map<string, WorkflowSpanContext>();
  private spanHistory: WorkflowSpanContext[] = [];
  private tracingStats = {
    totalSpans: 0,
    activeSpansCount: 0,
    completedSpans: 0,
    errorSpans: 0
  };

  constructor(private config: TracingConfig) {
    logger.info('TracingManager initialized', {
      enabled: config.enabled,
      serviceName: config.serviceName,
      environment: config.environment,
      samplingRate: config.samplingRate,
      exporters: config.exporters.length
    });
  }

  /**
   * Initialize tracing system
   */
  async initialize(): Promise<void> {
    if (!this.config.enabled) {
      logger.debug('Tracing disabled in configuration');
      return;
    }

    try {
      // Initialize OpenTelemetry (simplified version)
      // In a real implementation, this would configure actual OTel SDK
      this.isEnabled = true;

      logger.info('TracingManager initialized successfully', {
        serviceName: this.config.serviceName,
        environment: this.config.environment,
        enabledExporters: this.config.exporters.filter(e => e.enabled).length
      });

    } catch (error) {
      logger.error('Failed to initialize TracingManager', {
        error: error instanceof Error ? error.message : String(error)
      });
      this.isEnabled = false;
    }
  }

  /**
   * Shutdown tracing system
   */
  async shutdown(): Promise<void> {
    if (!this.isEnabled) {
      return;
    }

    try {
      // Finish any remaining active spans
      for (const [_spanId, span] of this.activeSpans) {
        await this.finishSpan(span.spanId, { 
          status: 'cancelled', 
          message: 'Span finished during shutdown' 
        });
      }

      this.isEnabled = false;

      logger.info('TracingManager shutdown completed', {
        totalSpans: this.tracingStats.totalSpans,
        completedSpans: this.tracingStats.completedSpans,
        errorSpans: this.tracingStats.errorSpans
      });

    } catch (error) {
      logger.error('Error during TracingManager shutdown', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  // ============================================
  // WORKFLOW TRACING
  // ============================================

  /**
   * Start a new workflow execution trace
   */
  async startWorkflowTrace(
    workflowId: UUID,
    executionId: UUID,
    workflowName?: string,
    metadata?: Record<string, any>
  ): Promise<WorkflowSpanContext | null> {
    if (!this.isEnabled || !this.shouldSample()) {
      return null;
    }

    const traceId = this.generateTraceId();
    const spanId = this.generateSpanId();

    const spanContext: WorkflowSpanContext = {
      traceId,
      spanId,
      workflowId,
      executionId,
      startTime: Date.now(),
      status: 'running',
      tags: {
        'workflow.id': workflowId,
        'execution.id': executionId,
        'workflow.name': workflowName || 'unknown',
        'span.kind': SpanKind.SERVER,
        'service.name': this.config.serviceName,
        'service.version': this.config.serviceVersion,
        'environment': this.config.environment,
        ...metadata
      },
      logs: []
    };

    // Store active span
    this.activeSpans.set(spanId, spanContext);
    this.tracingStats.totalSpans++;
    this.tracingStats.activeSpansCount++;

    // Add initial log entry
    this.addSpanLog(spanContext, {
      level: 'info',
      message: `Workflow execution started: ${workflowName || workflowId}`,
      fields: { workflowId, executionId, workflowName }
    });

    logger.debug('Workflow trace started', {
      traceId,
      spanId,
      workflowId,
      executionId,
      workflowName
    });

    return spanContext;
  }

  /**
   * Start a node execution span within a workflow trace
   */
  async startNodeSpan(
    nodeId: string,
    nodeType: string,
    parentSpan: WorkflowSpanContext,
    nodeConfig?: Record<string, any>
  ): Promise<WorkflowSpanContext | null> {
    if (!this.isEnabled) {
      return null;
    }

    const spanId = this.generateSpanId();

    const spanContext: WorkflowSpanContext = {
      traceId: parentSpan.traceId,
      spanId,
      parentSpanId: parentSpan.spanId,
      workflowId: parentSpan.workflowId,
      executionId: parentSpan.executionId,
      nodeId,
      nodeType,
      startTime: Date.now(),
      status: 'running',
      tags: {
        'node.id': nodeId,
        'node.type': nodeType,
        'parent.span.id': parentSpan.spanId,
        'workflow.id': parentSpan.workflowId,
        'execution.id': parentSpan.executionId,
        'span.kind': SpanKind.INTERNAL,
        'service.name': this.config.serviceName,
        ...this.extractNodeConfigTags(nodeConfig)
      },
      logs: []
    };

    // Store active span
    this.activeSpans.set(spanId, spanContext);
    this.tracingStats.totalSpans++;
    this.tracingStats.activeSpansCount++;

    // Add initial log entry
    this.addSpanLog(spanContext, {
      level: 'info',
      message: `Node execution started: ${nodeType}`,
      fields: { nodeId, nodeType, nodeConfig: this.sanitizeNodeConfig(nodeConfig) }
    });

    logger.debug('Node span started', {
      traceId: parentSpan.traceId,
      spanId,
      nodeId,
      nodeType,
      parentSpanId: parentSpan.spanId
    });

    return spanContext;
  }

  /**
   * Start an AI model call span for detailed AI interaction tracing
   */
  async startAISpan(
    model: string,
    operation: string,
    parentSpan: WorkflowSpanContext,
    aiMetadata?: {
      prompt?: string;
      maxTokens?: number;
      temperature?: number;
      model?: string;
    }
  ): Promise<WorkflowSpanContext | null> {
    if (!this.isEnabled) {
      return null;
    }

    const spanId = this.generateSpanId();

    const spanContext: WorkflowSpanContext = {
      traceId: parentSpan.traceId,
      spanId,
      parentSpanId: parentSpan.spanId,
      workflowId: parentSpan.workflowId,
      executionId: parentSpan.executionId,
      nodeId: parentSpan.nodeId,
      nodeType: parentSpan.nodeType,
      startTime: Date.now(),
      status: 'running',
      tags: {
        'ai.model': model,
        'ai.operation': operation,
        'ai.provider': this.extractProviderFromModel(model),
        'parent.span.id': parentSpan.spanId,
        'node.id': parentSpan.nodeId || 'unknown',
        'node.type': parentSpan.nodeType || 'ai_completion',
        'span.kind': SpanKind.CLIENT,
        'service.name': this.config.serviceName,
        ...this.extractAIMetadataTags(aiMetadata)
      },
      logs: []
    };

    // Store active span
    this.activeSpans.set(spanId, spanContext);
    this.tracingStats.totalSpans++;
    this.tracingStats.activeSpansCount++;

    // Add initial log entry
    this.addSpanLog(spanContext, {
      level: 'info',
      message: `AI model call started: ${operation}`,
      fields: { 
        model, 
        operation,
        promptLength: aiMetadata?.prompt?.length,
        maxTokens: aiMetadata?.maxTokens,
        temperature: aiMetadata?.temperature
      }
    });

    logger.debug('AI span started', {
      traceId: parentSpan.traceId,
      spanId,
      model,
      operation,
      nodeId: parentSpan.nodeId
    });

    return spanContext;
  }

  // ============================================
  // SPAN LIFECYCLE MANAGEMENT
  // ============================================

  /**
   * Finish a span with status and optional metadata
   */
  async finishSpan(
    spanId: string,
    completion: {
      status: 'completed' | 'failed' | 'cancelled';
      message?: string;
      error?: Error | string;
      result?: any;
      metadata?: Record<string, any>;
    }
  ): Promise<void> {
    const span = this.activeSpans.get(spanId);
    if (!span) {
      logger.warn(`Attempted to finish non-existent span: ${spanId}`);
      return;
    }

    const now = Date.now();
    span.endTime = now;
    span.status = completion.status;

    // Update span tags with completion metadata
    if (completion.metadata) {
      span.tags = { ...span.tags, ...completion.metadata };
    }

    // Add completion log
    const logLevel = completion.status === 'failed' ? 'error' : 'info';
    this.addSpanLog(span, {
      level: logLevel,
      message: completion.message || `Span ${completion.status}`,
      fields: {
        status: completion.status,
        duration: span.endTime - span.startTime,
        error: completion.error ? String(completion.error) : undefined,
        result: this.sanitizeSpanResult(completion.result)
      }
    });

    // Update statistics
    this.tracingStats.activeSpansCount--;
    if (completion.status === 'completed') {
      this.tracingStats.completedSpans++;
    } else if (completion.status === 'failed') {
      this.tracingStats.errorSpans++;
      
      // Add error tags
      if (completion.error) {
        span.tags['error'] = true;
        span.tags['error.type'] = completion.error instanceof Error 
          ? completion.error.constructor.name 
          : 'unknown';
        span.tags['error.message'] = String(completion.error);
      }
    }

    // Move to history and remove from active spans
    this.spanHistory.push(span);
    this.activeSpans.delete(spanId);

    // Maintain history size limit
    if (this.spanHistory.length > 1000) {
      this.spanHistory = this.spanHistory.slice(-500); // Keep last 500 spans
    }

    logger.debug('Span finished', {
      spanId,
      traceId: span.traceId,
      duration: span.endTime - span.startTime,
      status: completion.status,
      nodeId: span.nodeId,
      nodeType: span.nodeType
    });

    // Export span to configured exporters
    await this.exportSpan(span);
  }

  /**
   * Add a log entry to a span
   */
  addSpanLog(span: WorkflowSpanContext, log: Omit<SpanLog, 'timestamp'>): void {
    const logEntry: SpanLog = {
      timestamp: Date.now(),
      ...log
    };

    span.logs.push(logEntry);

    // Limit log entries per span
    if (span.logs.length > 100) {
      span.logs = span.logs.slice(-50); // Keep last 50 logs
    }
  }

  /**
   * Add tags to an active span
   */
  setSpanTags(spanId: string, tags: Record<string, string | number | boolean>): void {
    const span = this.activeSpans.get(spanId);
    if (span) {
      span.tags = { ...span.tags, ...tags };
    }
  }

  /**
   * Set span error status with error details
   */
  setSpanError(spanId: string, error: Error | string, metadata?: Record<string, any>): void {
    const span = this.activeSpans.get(spanId);
    if (!span) {
      return;
    }

    span.status = 'failed';
    span.tags['error'] = true;
    span.tags['error.type'] = error instanceof Error ? error.constructor.name : 'unknown';
    span.tags['error.message'] = String(error);

    if (metadata) {
      Object.entries(metadata).forEach(([key, value]) => {
        span.tags[`error.${key}`] = String(value);
      });
    }

    this.addSpanLog(span, {
      level: 'error',
      message: `Error occurred: ${String(error)}`,
      fields: {
        error: String(error),
        stack: error instanceof Error ? error.stack : undefined,
        ...metadata
      }
    });
  }

  // ============================================
  // TRACE ANALYSIS & RETRIEVAL
  // ============================================

  /**
   * Get active spans for monitoring
   */
  getActiveSpans(): WorkflowSpanContext[] {
    return Array.from(this.activeSpans.values());
  }

  /**
   * Get completed spans by trace ID
   */
  getTraceSpans(traceId: string): WorkflowSpanContext[] {
    return this.spanHistory.filter(span => span.traceId === traceId);
  }

  /**
   * Get spans for a specific execution
   */
  getExecutionSpans(executionId: UUID): WorkflowSpanContext[] {
    const activeSpans = Array.from(this.activeSpans.values())
      .filter(span => span.executionId === executionId);
    
    const historicalSpans = this.spanHistory
      .filter(span => span.executionId === executionId);
    
    return [...activeSpans, ...historicalSpans];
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
    return {
      enabled: this.isEnabled,
      totalSpans: this.tracingStats.totalSpans,
      activeSpans: this.tracingStats.activeSpansCount,
      completedSpans: this.tracingStats.completedSpans,
      errorSpans: this.tracingStats.errorSpans,
      samplingRate: this.config.samplingRate
    };
  }

  /**
   * Analyze execution performance from traces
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
    const spans = this.getExecutionSpans(executionId);
    
    // Find workflow root span
    const workflowSpan = spans.find(s => !s.parentSpanId);
    const totalDuration = workflowSpan 
      ? (workflowSpan.endTime || Date.now()) - workflowSpan.startTime
      : 0;

    // Analyze node performance
    const nodeSpans = spans.filter(s => s.nodeId && s.parentSpanId);
    const nodeBreakdown = nodeSpans.map(span => ({
      nodeId: span.nodeId!,
      nodeType: span.nodeType!,
      duration: (span.endTime || Date.now()) - span.startTime,
      status: span.status
    }));

    // Find bottlenecks (nodes taking more than 20% of total time)
    const bottlenecks = nodeBreakdown
      .filter(node => node.duration > totalDuration * 0.2)
      .map(node => ({
        ...node,
        percentage: Math.round((node.duration / totalDuration) * 100)
      }))
      .sort((a, b) => b.duration - a.duration);

    // Critical path analysis (simplified)
    const criticalPath = nodeBreakdown
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 5)
      .map(node => node.nodeId);

    return {
      totalDuration,
      nodeBreakdown,
      criticalPath,
      bottlenecks
    };
  }

  // ============================================
  // UTILITY METHODS
  // ============================================

  private shouldSample(): boolean {
    // eslint-disable-next-line no-restricted-syntax -- Math.random is acceptable for sampling probability (not ID generation)
    return Math.random() < this.config.samplingRate;
  }

  private generateTraceId(): string {
    // Cryptographically random 128-bit trace ID (W3C Trace Context format)
    return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').substring(0, 0);
  }

  private generateSpanId(): string {
    // Cryptographically random 64-bit span ID
    return crypto.randomUUID().replace(/-/g, '').substring(0, 16);
  }

  private extractProviderFromModel(model: string): string {
    // Simple provider extraction from model name
    if (model.includes('gpt')) return 'openai';
    if (model.includes('claude')) return 'anthropic';
    if (model.includes('gemini')) return 'google';
    if (model.includes('llama')) return 'meta';
    return 'unknown';
  }

  private extractNodeConfigTags(config?: Record<string, any>): Record<string, string> {
    if (!config) return {};

    const tags: Record<string, string> = {};

    // Extract safe, non-sensitive configuration tags
    const safeTags = ['url', 'method', 'model', 'temperature', 'max_tokens', 'timeout'];
    
    for (const key of safeTags) {
      if (config[key] !== undefined) {
        tags[`node.config.${key}`] = String(config[key]);
      }
    }

    return tags;
  }

  private extractAIMetadataTags(metadata?: Record<string, any>): Record<string, string> {
    if (!metadata) return {};

    const tags: Record<string, string> = {};

    if (metadata.maxTokens) tags['ai.max_tokens'] = String(metadata.maxTokens);
    if (metadata.temperature) tags['ai.temperature'] = String(metadata.temperature);
    if (metadata.prompt) tags['ai.prompt_length'] = String(metadata.prompt.length);

    return tags;
  }

  private sanitizeNodeConfig(config?: Record<string, any>): Record<string, any> {
    if (!config) return {};

    const sanitized = { ...config };

    // Remove sensitive fields
    const sensitiveFields = ['api_key', 'secret', 'password', 'token', 'credentials'];
    
    for (const field of sensitiveFields) {
      if (sanitized[field]) {
        sanitized[field] = '[REDACTED]';
      }
    }

    return sanitized;
  }

  private sanitizeSpanResult(result?: any): any {
    if (!result) return undefined;

    // Limit result size for tracing
    const resultStr = JSON.stringify(result);
    if (resultStr.length > 1000) {
      return `[TRUNCATED: ${resultStr.substring(0, 1000)}...]`;
    }

    return result;
  }

  private async exportSpan(span: WorkflowSpanContext): Promise<void> {
    if (!this.config.enabled) return;

    for (const exporter of this.config.exporters) {
      if (!exporter.enabled) continue;

      try {
        await this.exportToProvider(span, exporter);
      } catch (error) {
        logger.warn(`Failed to export span to ${exporter.type}`, {
          spanId: span.spanId,
          traceId: span.traceId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  private async exportToProvider(span: WorkflowSpanContext, exporter: any): Promise<void> {
    // Simplified exporter implementation
    switch (exporter.type) {
      case 'console':
        this.exportToConsole(span);
        break;
      
      case 'jaeger':
      case 'zipkin':
      case 'otlp':
        // In a real implementation, these would send to actual tracing backends
        logger.debug(`Exporting span to ${exporter.type}`, {
          spanId: span.spanId,
          traceId: span.traceId,
          endpoint: exporter.endpoint
        });
        break;
    }
  }

  private exportToConsole(span: WorkflowSpanContext): void {
    const duration = span.endTime ? span.endTime - span.startTime : undefined;
    const durationStr = duration !== undefined ? `${duration}ms` : 'ongoing';
    
    logger.debug('Trace Span', {
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      operationName: span.nodeType || 'workflow',
      duration,
      durationDisplay: durationStr,
      status: span.status,
      tags: span.tags,
      logCount: span.logs.length
    });
  }
}

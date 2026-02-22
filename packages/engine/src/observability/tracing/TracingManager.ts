/**
 * TracingManager - OpenTelemetry-based Distributed Tracing System
 *
 * Wraps the OpenTelemetry API to provide workflow-scoped span management.
 * Uses trace.getTracer() from @opentelemetry/api, which is a no-op when no
 * SDK is registered — meaning the engine never fails when OTel SDK is absent.
 *
 * Key design decisions:
 * - The engine depends on @opentelemetry/api (stable API surface)
 * - The OTel SDK (NodeSDK + exporter) is an optional peer dep for consumers
 * - When no SDK is initialized, all OTel calls become no-ops via the API noop
 * - ObservabilityManager's public API is preserved — same return types/shape
 * - AI node spans carry gen_ai.* attributes per OTel AI semantic conventions
 */

import { trace, SpanStatusCode, SpanKind, context, Span } from '@opentelemetry/api';
import { logger } from '../../utils/logger';
import { TracingConfig } from '../../types/observability';
import { UUID } from '../../types/common';

/**
 * Workflow-specific span context for tracing.
 * Returned to callers (ObservabilityManager) for span correlation.
 * Preserved for backward compatibility with existing callers.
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
 * Span status for compatibility
 * @deprecated Use SpanStatusCode from @opentelemetry/api directly
 */
export enum SpanStatus {
  UNSET = 'UNSET',
  OK = 'OK',
  ERROR = 'ERROR'
}

// Module-level OTel tracer. Uses @opentelemetry/api which provides a no-op
// implementation when no SDK is registered — zero-failure guarantee.
const tracer = trace.getTracer('f8synapse-engine', '0.1.0');

/**
 * TracingManager - real OpenTelemetry spans via trace.getTracer().
 *
 * When no OTel SDK is initialized (no NodeSDK.start() called), all span
 * operations become no-ops via the OTel API's built-in noop provider.
 * No errors, no data loss — just silent no-ops.
 */
export class TracingManager {
  // Map from our internal spanId → real OTel Span
  private otelSpans = new Map<string, Span>();
  // Map from executionId → workflow SpanContext (for parent linking)
  private workflowContexts = new Map<UUID, { span: Span; context: WorkflowSpanContext }>();
  // Map from `${executionId}:${nodeId}` → OTel Span (for node spans)
  private nodeSpans = new Map<string, Span>();

  // Legacy internal tracking preserved for getTracingStats() and analyzeExecutionPerformance()
  private activeSpanContexts = new Map<string, WorkflowSpanContext>();
  private spanHistory: WorkflowSpanContext[] = [];
  private tracingStats = {
    totalSpans: 0,
    activeSpansCount: 0,
    completedSpans: 0,
    errorSpans: 0
  };

  constructor(private config: TracingConfig) {
    logger.info('TracingManager initialized (OTel API)', {
      enabled: config.enabled,
      serviceName: config.serviceName,
      environment: config.environment,
      samplingRate: config.samplingRate,
    });
  }

  /**
   * Initialize tracing system.
   * With the OTel API approach, initialization is a no-op here — the real
   * SDK initialization is done by consumers via initializeOtlpTracing().
   */
  async initialize(): Promise<void> {
    logger.info('TracingManager ready (OTel API noop until SDK registered)', {
      serviceName: this.config.serviceName,
    });
  }

  /**
   * Shutdown tracing — ends any remaining active spans.
   */
  async shutdown(): Promise<void> {
    // End all remaining active spans
    for (const [spanId, ctx] of this.activeSpanContexts) {
      const otelSpan = this.otelSpans.get(spanId);
      if (otelSpan) {
        otelSpan.setStatus({ code: SpanStatusCode.ERROR, message: 'Span ended during shutdown' });
        otelSpan.end();
        this.otelSpans.delete(spanId);
      }
      ctx.status = 'cancelled';
      ctx.endTime = Date.now();
      this.spanHistory.push(ctx);
    }
    this.activeSpanContexts.clear();
    this.workflowContexts.clear();
    this.nodeSpans.clear();

    logger.info('TracingManager shutdown completed', {
      totalSpans: this.tracingStats.totalSpans,
      completedSpans: this.tracingStats.completedSpans,
      errorSpans: this.tracingStats.errorSpans,
    });
  }

  // ============================================
  // WORKFLOW TRACING
  // ============================================

  /**
   * Start a new workflow execution trace.
   * Creates a real OTel span via tracer.startSpan() as the root span.
   */
  async startWorkflowTrace(
    workflowId: UUID,
    executionId: UUID,
    workflowName?: string,
    metadata?: Record<string, any>
  ): Promise<WorkflowSpanContext | null> {
    if (!this.config.enabled || !this.shouldSample()) {
      return null;
    }

    const otelSpan = tracer.startSpan(`workflow ${workflowName ?? workflowId}`, {
      kind: SpanKind.SERVER,
      attributes: {
        'workflow.id': workflowId,
        'execution.id': executionId,
        'workflow.name': workflowName ?? 'unknown',
        'service.name': this.config.serviceName,
        'service.version': this.config.serviceVersion,
        'deployment.environment': this.config.environment,
        ...(metadata ? this.flattenAttributes(metadata) : {}),
      },
    });

    const spanContext = otelSpan.spanContext();
    // Use OTel's traceId/spanId for the wrapper (hex strings)
    const spanId = spanContext.spanId;
    const traceId = spanContext.traceId;

    const ctx: WorkflowSpanContext = {
      traceId,
      spanId,
      workflowId,
      executionId,
      startTime: Date.now(),
      status: 'running',
      tags: {
        'workflow.id': workflowId,
        'execution.id': executionId,
        'workflow.name': workflowName ?? 'unknown',
      },
      logs: [],
    };

    this.otelSpans.set(spanId, otelSpan);
    this.activeSpanContexts.set(spanId, ctx);
    this.workflowContexts.set(executionId, { span: otelSpan, context: ctx });
    this.tracingStats.totalSpans++;
    this.tracingStats.activeSpansCount++;

    logger.debug('Workflow trace started (OTel)', {
      traceId,
      spanId,
      workflowId,
      executionId,
      workflowName,
    });

    return ctx;
  }

  /**
   * Start a node execution span as child of the workflow root span.
   * Uses context.with() for proper OTel parent-child linking.
   */
  async startNodeSpan(
    executionId: UUID,
    nodeId: string,
    nodeType: string
  ): Promise<WorkflowSpanContext | null>;
  /**
   * @deprecated Use startNodeSpan(executionId, nodeId, nodeType) instead.
   * Legacy signature retained for ObservabilityManager compatibility.
   */
  async startNodeSpan(
    nodeId: string,
    nodeType: string,
    parentSpan: WorkflowSpanContext,
    nodeConfig?: Record<string, any>
  ): Promise<WorkflowSpanContext | null>;
  async startNodeSpan(
    nodeIdOrExecutionId: string,
    nodeTypeOrNodeId: string,
    parentSpanOrNodeType?: WorkflowSpanContext | string,
    nodeConfig?: Record<string, any>
  ): Promise<WorkflowSpanContext | null> {
    if (!this.config.enabled) {
      return null;
    }

    let executionId: UUID;
    let nodeId: string;
    let nodeType: string;
    let parentOtelCtx: ReturnType<typeof context.active>;
    let parentSpanId: string | undefined;

    if (typeof parentSpanOrNodeType === 'object' && parentSpanOrNodeType !== null) {
      // Legacy signature: startNodeSpan(nodeId, nodeType, parentSpan, nodeConfig?)
      nodeId = nodeIdOrExecutionId;
      nodeType = nodeTypeOrNodeId;
      const parentSpan = parentSpanOrNodeType;
      executionId = parentSpan.executionId;

      const parentOtelSpan = this.otelSpans.get(parentSpan.spanId);
      if (parentOtelSpan) {
        parentOtelCtx = trace.setSpan(context.active(), parentOtelSpan);
        parentSpanId = parentSpan.spanId;
      } else {
        parentOtelCtx = context.active();
      }
    } else {
      // New signature: startNodeSpan(executionId, nodeId, nodeType)
      executionId = nodeIdOrExecutionId as UUID;
      nodeId = nodeTypeOrNodeId;
      nodeType = typeof parentSpanOrNodeType === 'string' ? parentSpanOrNodeType : 'unknown';

      const workflowEntry = this.workflowContexts.get(executionId);
      if (workflowEntry) {
        parentOtelCtx = trace.setSpan(context.active(), workflowEntry.span);
        parentSpanId = workflowEntry.context.spanId;
      } else {
        parentOtelCtx = context.active();
      }
    }

    let otelSpan!: Span;
    context.with(parentOtelCtx, () => {
      otelSpan = tracer.startSpan(`node ${nodeId}`, {
        kind: SpanKind.INTERNAL,
        attributes: {
          'node.id': nodeId,
          'node.type': nodeType,
          'execution.id': executionId,
          ...(nodeConfig ? this.flattenAttributes(nodeConfig) : {}),
        },
      });
    });

    const spanContext = otelSpan.spanContext();
    const spanId = spanContext.spanId;
    const traceId = spanContext.traceId;

    const ctx: WorkflowSpanContext = {
      traceId,
      spanId,
      parentSpanId,
      workflowId: (this.workflowContexts.get(executionId)?.context.workflowId ?? executionId) as UUID,
      executionId,
      nodeId,
      nodeType,
      startTime: Date.now(),
      status: 'running',
      tags: { 'node.id': nodeId, 'node.type': nodeType, 'execution.id': executionId },
      logs: [],
    };

    this.otelSpans.set(spanId, otelSpan);
    this.activeSpanContexts.set(spanId, ctx);
    this.nodeSpans.set(`${executionId}:${nodeId}`, otelSpan);
    this.tracingStats.totalSpans++;
    this.tracingStats.activeSpansCount++;

    return ctx;
  }

  /**
   * End a node span by executionId + nodeId.
   */
  async endNodeSpan(executionId: UUID, nodeId: string, status: 'completed' | 'failed' | 'cancelled', error?: Error): Promise<void> {
    const key = `${executionId}:${nodeId}`;
    const otelSpan = this.nodeSpans.get(key);
    if (!otelSpan) {
      return;
    }

    if (status === 'failed' && error) {
      otelSpan.recordException(error);
      otelSpan.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    } else if (status === 'completed') {
      otelSpan.setStatus({ code: SpanStatusCode.OK });
    }

    otelSpan.end();
    this.nodeSpans.delete(key);

    // Update internal tracking
    const spanId = otelSpan.spanContext().spanId;
    const ctx = this.activeSpanContexts.get(spanId);
    if (ctx) {
      ctx.status = status;
      ctx.endTime = Date.now();
      this.activeSpanContexts.delete(spanId);
      this.spanHistory.push(ctx);
      this.otelSpans.delete(spanId);
      this.tracingStats.activeSpansCount--;
      if (status === 'completed') this.tracingStats.completedSpans++;
      else if (status === 'failed') this.tracingStats.errorSpans++;
    }
  }

  /**
   * End a workflow trace by executionId.
   */
  async endWorkflowTrace(executionId: UUID, status: 'completed' | 'failed' | 'cancelled', error?: Error): Promise<void> {
    const entry = this.workflowContexts.get(executionId);
    if (!entry) return;

    const { span: otelSpan, context: ctx } = entry;

    if (status === 'failed' && error) {
      otelSpan.recordException(error);
      otelSpan.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    } else if (status === 'completed') {
      otelSpan.setStatus({ code: SpanStatusCode.OK });
    }

    otelSpan.end();
    this.workflowContexts.delete(executionId);

    const spanId = ctx.spanId;
    ctx.status = status;
    ctx.endTime = Date.now();
    this.activeSpanContexts.delete(spanId);
    this.spanHistory.push(ctx);
    this.otelSpans.delete(spanId);
    this.tracingStats.activeSpansCount--;
    if (status === 'completed') this.tracingStats.completedSpans++;
    else if (status === 'failed') this.tracingStats.errorSpans++;
  }

  /**
   * Start an AI model call span with gen_ai semantic convention attributes.
   * Uses string literals because gen_ai constants may not be stable in all semconv versions.
   * Overloaded to accept either new signature (executionId, provider, model, operation)
   * or legacy signature (model, operation, parentSpan, aiMetadata?).
   */
  async startAISpan(
    executionId: UUID,
    provider: string,
    model: string,
    operation: string
  ): Promise<WorkflowSpanContext | null>;
  /**
   * @deprecated Use startAISpan(executionId, provider, model, operation) instead.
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
  ): Promise<WorkflowSpanContext | null>;
  async startAISpan(
    executionIdOrModel: string,
    providerOrOperation: string,
    modelOrParentSpan?: string | WorkflowSpanContext,
    operationOrAiMeta?: string | { prompt?: string; maxTokens?: number; temperature?: number; model?: string }
  ): Promise<WorkflowSpanContext | null> {
    if (!this.config.enabled) {
      return null;
    }

    let executionId: UUID;
    let provider: string;
    let model: string;
    let operation: string;
    let parentOtelCtx: ReturnType<typeof context.active>;
    let parentSpanId: string | undefined;

    if (typeof modelOrParentSpan === 'object' && modelOrParentSpan !== null) {
      // Legacy signature: startAISpan(model, operation, parentSpan, aiMetadata?)
      model = executionIdOrModel;
      operation = providerOrOperation;
      const parentSpan = modelOrParentSpan;
      executionId = parentSpan.executionId;
      provider = this.extractProviderFromModel(model);

      const parentOtelSpan = this.otelSpans.get(parentSpan.spanId);
      if (parentOtelSpan) {
        parentOtelCtx = trace.setSpan(context.active(), parentOtelSpan);
        parentSpanId = parentSpan.spanId;
      } else {
        parentOtelCtx = context.active();
      }
    } else {
      // New signature: startAISpan(executionId, provider, model, operation)
      executionId = executionIdOrModel as UUID;
      provider = providerOrOperation;
      model = typeof modelOrParentSpan === 'string' ? modelOrParentSpan : '';
      operation = typeof operationOrAiMeta === 'string' ? operationOrAiMeta : 'chat';

      const workflowEntry = this.workflowContexts.get(executionId);
      if (workflowEntry) {
        parentOtelCtx = trace.setSpan(context.active(), workflowEntry.span);
        parentSpanId = workflowEntry.context.spanId;
      } else {
        parentOtelCtx = context.active();
      }
    }

    let otelSpan!: Span;
    context.with(parentOtelCtx, () => {
      otelSpan = tracer.startSpan(`${provider}.${operation}`, {
        kind: SpanKind.CLIENT,
        attributes: {
          // OTel AI semantic conventions (gen_ai.*) — string literals used because
          // the gen_ai constants are still draft/experimental in semconv as of Feb 2026.
          'gen_ai.system': provider,
          'gen_ai.request.model': model,
          'gen_ai.operation.name': operation,
          'execution.id': executionId,
        },
      });
    });

    const spanContext = otelSpan.spanContext();
    const spanId = spanContext.spanId;
    const traceId = spanContext.traceId;

    const ctx: WorkflowSpanContext = {
      traceId,
      spanId,
      parentSpanId,
      workflowId: (this.workflowContexts.get(executionId)?.context.workflowId ?? executionId) as UUID,
      executionId,
      startTime: Date.now(),
      status: 'running',
      tags: {
        'gen_ai.system': provider,
        'gen_ai.request.model': model,
        'gen_ai.operation.name': operation,
      },
      logs: [],
    };

    this.otelSpans.set(spanId, otelSpan);
    this.activeSpanContexts.set(spanId, ctx);
    this.tracingStats.totalSpans++;
    this.tracingStats.activeSpansCount++;

    return ctx;
  }

  /**
   * Record AI token usage on the active span for a given executionId + nodeId.
   * Adds gen_ai.usage.input_tokens and gen_ai.usage.output_tokens attributes.
   */
  recordAITokenUsage(executionId: UUID, nodeId: string, inputTokens: number, outputTokens: number): void {
    const key = `${executionId}:${nodeId}`;
    const otelSpan = this.nodeSpans.get(key);
    if (otelSpan) {
      otelSpan.setAttributes({
        'gen_ai.usage.input_tokens': inputTokens,
        'gen_ai.usage.output_tokens': outputTokens,
      });
    }
  }

  // ============================================
  // SPAN LIFECYCLE (Legacy — used by ObservabilityManager)
  // ============================================

  /**
   * Finish a span by spanId (legacy API used by ObservabilityManager).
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
    const otelSpan = this.otelSpans.get(spanId);
    if (!otelSpan) {
      logger.warn(`Attempted to finish non-existent span: ${spanId}`);
      return;
    }

    if (completion.status === 'failed' && completion.error) {
      const err = completion.error instanceof Error ? completion.error : new Error(String(completion.error));
      otelSpan.recordException(err);
      otelSpan.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
    } else if (completion.status === 'completed') {
      otelSpan.setStatus({ code: SpanStatusCode.OK });
    }

    if (completion.metadata) {
      otelSpan.setAttributes(this.flattenAttributes(completion.metadata));
    }

    otelSpan.end();
    this.otelSpans.delete(spanId);

    const ctx = this.activeSpanContexts.get(spanId);
    if (ctx) {
      ctx.status = completion.status;
      ctx.endTime = Date.now();
      if (completion.metadata) {
        ctx.tags = { ...ctx.tags, ...this.flattenAttributes(completion.metadata) };
      }
      this.activeSpanContexts.delete(spanId);
      this.spanHistory.push(ctx);

      // Also clean up from workflowContexts if this was a workflow root span
      if (ctx.executionId) {
        const entry = this.workflowContexts.get(ctx.executionId);
        if (entry && entry.context.spanId === spanId) {
          this.workflowContexts.delete(ctx.executionId);
        }
      }
    }

    this.tracingStats.activeSpansCount = Math.max(0, this.tracingStats.activeSpansCount - 1);
    if (completion.status === 'completed') this.tracingStats.completedSpans++;
    else if (completion.status === 'failed') this.tracingStats.errorSpans++;

    // Maintain history size
    if (this.spanHistory.length > 1000) {
      this.spanHistory = this.spanHistory.slice(-500);
    }

    logger.debug('Span finished (OTel)', { spanId, status: completion.status });
  }

  /**
   * Add a log entry to a span.
   */
  addSpanLog(span: WorkflowSpanContext, log: Omit<SpanLog, 'timestamp'>): void {
    span.logs.push({ timestamp: Date.now(), ...log });
    if (span.logs.length > 100) {
      span.logs = span.logs.slice(-50);
    }
  }

  /**
   * Add attributes to an active span.
   */
  setSpanTags(spanId: string, tags: Record<string, string | number | boolean>): void {
    const otelSpan = this.otelSpans.get(spanId);
    if (otelSpan) {
      otelSpan.setAttributes(tags);
    }
    const ctx = this.activeSpanContexts.get(spanId);
    if (ctx) {
      ctx.tags = { ...ctx.tags, ...tags };
    }
  }

  /**
   * Set span error status.
   */
  setSpanError(spanId: string, error: Error | string, metadata?: Record<string, any>): void {
    const otelSpan = this.otelSpans.get(spanId);
    if (otelSpan) {
      const err = error instanceof Error ? error : new Error(String(error));
      otelSpan.recordException(err);
      otelSpan.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
      if (metadata) otelSpan.setAttributes(this.flattenAttributes(metadata));
    }
    const ctx = this.activeSpanContexts.get(spanId);
    if (ctx) {
      ctx.status = 'failed';
      ctx.tags['error'] = true;
      ctx.tags['error.message'] = String(error);
    }
  }

  // ============================================
  // TRACE ANALYSIS & RETRIEVAL
  // ============================================

  getActiveSpans(): WorkflowSpanContext[] {
    return Array.from(this.activeSpanContexts.values());
  }

  getTraceSpans(traceId: string): WorkflowSpanContext[] {
    return this.spanHistory.filter(s => s.traceId === traceId);
  }

  getExecutionSpans(executionId: UUID): WorkflowSpanContext[] {
    const active = Array.from(this.activeSpanContexts.values()).filter(s => s.executionId === executionId);
    const historical = this.spanHistory.filter(s => s.executionId === executionId);
    return [...active, ...historical];
  }

  getTracingStats(): {
    enabled: boolean;
    totalSpans: number;
    activeSpans: number;
    completedSpans: number;
    errorSpans: number;
    samplingRate: number;
  } {
    return {
      enabled: this.config.enabled,
      totalSpans: this.tracingStats.totalSpans,
      activeSpans: this.tracingStats.activeSpansCount,
      completedSpans: this.tracingStats.completedSpans,
      errorSpans: this.tracingStats.errorSpans,
      samplingRate: this.config.samplingRate,
    };
  }

  analyzeExecutionPerformance(executionId: UUID): {
    totalDuration: number;
    nodeBreakdown: Array<{ nodeId: string; nodeType: string; duration: number; status: string }>;
    criticalPath: string[];
    bottlenecks: Array<{ nodeId: string; nodeType: string; duration: number; percentage: number }>;
  } {
    const spans = this.getExecutionSpans(executionId);
    const workflowSpan = spans.find(s => !s.parentSpanId);
    const totalDuration = workflowSpan ? (workflowSpan.endTime ?? Date.now()) - workflowSpan.startTime : 0;

    const nodeSpans = spans.filter(s => s.nodeId && s.parentSpanId);
    const nodeBreakdown = nodeSpans.map(span => ({
      nodeId: span.nodeId!,
      nodeType: span.nodeType!,
      duration: (span.endTime ?? Date.now()) - span.startTime,
      status: span.status,
    }));

    const bottlenecks = nodeBreakdown
      .filter(n => n.duration > totalDuration * 0.2)
      .map(n => ({ ...n, percentage: Math.round((n.duration / totalDuration) * 100) }))
      .sort((a, b) => b.duration - a.duration);

    const criticalPath = nodeBreakdown
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 5)
      .map(n => n.nodeId);

    return { totalDuration, nodeBreakdown, criticalPath, bottlenecks };
  }

  // ============================================
  // PRIVATE UTILITIES
  // ============================================

  private shouldSample(): boolean {
    // eslint-disable-next-line no-restricted-syntax -- Math.random is acceptable for sampling probability (not ID generation)
    return Math.random() < this.config.samplingRate;
  }

  private extractProviderFromModel(model: string): string {
    if (model.includes('gpt')) return 'openai';
    if (model.includes('claude')) return 'anthropic';
    if (model.includes('gemini')) return 'google';
    if (model.includes('llama')) return 'meta';
    return 'unknown';
  }

  /**
   * Flatten a metadata object into OTel-compatible string/number/boolean attributes.
   * Skips nested objects and arrays — only includes scalar values.
   */
  private flattenAttributes(obj: Record<string, any>): Record<string, string | number | boolean> {
    const result: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        result[key] = value;
      } else if (value !== null && value !== undefined) {
        result[key] = String(value);
      }
    }
    return result;
  }
}

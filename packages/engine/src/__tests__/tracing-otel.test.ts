/**
 * TracingManager OTel integration tests
 *
 * Tests that TracingManager:
 * 1. Creates real OTel spans via trace.getTracer() → tracer.startSpan()
 * 2. Creates parent-child span relationships
 * 3. Adds gen_ai.* attributes on AI spans
 * 4. Does not throw when no OTel SDK is initialized (noop provider)
 * 5. finishSpan ends the OTel span with correct status
 *
 * Strategy: vi.mock('@opentelemetry/api') replaces the entire module so the
 * module-level `const tracer = trace.getTracer(...)` in TracingManager.ts
 * picks up our mock tracer. vi.hoisted() ensures the mock setup is available
 * before the module factory runs.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';

// ---------------------------------------------------------------------------
// vi.hoisted() creates variables that are available inside vi.mock() factories.
// This pattern is required because vi.mock() is hoisted above all imports.
// ---------------------------------------------------------------------------
const { mockSpans, getMockTracer } = vi.hoisted(() => {
  const mockSpans: any[] = [];
  let spanCounter = 0;

  function makeMockSpan(id: string) {
    const span: any = {
      _id: id,
      _ended: false,
      _status: null as any,
      _attributes: {} as Record<string, any>,
      spanContext: vi.fn(() => ({
        traceId: `trace-${id}`,
        spanId: `span-${id}`,
        traceFlags: 1,
      })),
      setAttribute: vi.fn((k: string, v: any) => { span._attributes[k] = v; return span; }),
      setAttributes: vi.fn((attrs: Record<string, any>) => { Object.assign(span._attributes, attrs); return span; }),
      addEvent: vi.fn(() => span),
      setStatus: vi.fn((s: any) => { span._status = s; return span; }),
      end: vi.fn(() => { span._ended = true; }),
      isRecording: vi.fn(() => true),
      recordException: vi.fn(),
      updateName: vi.fn(),
      addLink: vi.fn(),
      addLinks: vi.fn(),
    };
    return span;
  }

  const mockTracer = {
    startSpan: vi.fn((_name: string, _opts?: any) => {
      const span = makeMockSpan(`${spanCounter++}`);
      mockSpans.push(span);
      return span;
    }),
    startActiveSpan: vi.fn((_name: string, optOrFn: any, _ctxOrFn?: any, fn?: any) => {
      const cb = typeof fn === 'function' ? fn : typeof _ctxOrFn === 'function' ? _ctxOrFn : optOrFn;
      const span = makeMockSpan(`${spanCounter++}`);
      mockSpans.push(span);
      return cb(span);
    }),
  };

  function resetMocks() {
    mockSpans.length = 0;
    spanCounter = 0;
    mockTracer.startSpan.mockClear();
    mockTracer.startActiveSpan.mockClear();
    // Reinstall factory with fresh counter
    mockTracer.startSpan.mockImplementation((_name: string, _opts?: any) => {
      const span = makeMockSpan(`${spanCounter++}`);
      mockSpans.push(span);
      return span;
    });
  }

  return {
    mockSpans,
    getMockTracer: () => mockTracer,
    resetMocks,
    makeMockSpan,
  };
});

// ---------------------------------------------------------------------------
// Mock @opentelemetry/api — uses variables created via vi.hoisted() above
// ---------------------------------------------------------------------------
vi.mock('@opentelemetry/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('@opentelemetry/api')>();
  const mockTracer = getMockTracer();

  return {
    ...original,
    SpanKind: original.SpanKind,
    SpanStatusCode: original.SpanStatusCode,
    context: {
      ...original.context,
      active: vi.fn(() => original.ROOT_CONTEXT),
      with: vi.fn((_ctx: any, fn: any) => fn()),
    },
    trace: {
      ...original.trace,
      getTracer: vi.fn(() => mockTracer),
      setSpan: vi.fn((_ctx: any, _span: any) => original.ROOT_CONTEXT),
    },
  };
});

// Import TracingManager AFTER mock declaration
// (vi.mock is hoisted, so the module will use the mock above)
import { TracingManager } from '../observability/tracing/TracingManager';
import type { TracingConfig } from '../types/observability';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeConfig = (overrides: Partial<TracingConfig> = {}): TracingConfig => ({
  enabled: true,
  serviceName: 'test-service',
  serviceVersion: '1.0.0',
  environment: 'test',
  samplingRate: 1.0,
  exporters: [],
  enableAutoInstrumentation: false,
  ...overrides,
});

beforeEach(() => {
  // Clear spans array and reset mock call counts between tests
  mockSpans.length = 0;
  const tracer = getMockTracer();
  tracer.startSpan.mockClear();
  tracer.startActiveSpan.mockClear();

  // Reinstall the startSpan implementation with fresh counter
  let idx = 0;
  function makeFreshSpan(id: string) {
    const span: any = {
      _id: id,
      _ended: false,
      _status: null as any,
      _attributes: {} as Record<string, any>,
      spanContext: vi.fn(() => ({ traceId: `trace-${id}`, spanId: `span-${id}`, traceFlags: 1 })),
      setAttribute: vi.fn((k: string, v: any) => { span._attributes[k] = v; return span; }),
      setAttributes: vi.fn((attrs: Record<string, any>) => { Object.assign(span._attributes, attrs); return span; }),
      addEvent: vi.fn(() => span),
      setStatus: vi.fn((s: any) => { span._status = s; return span; }),
      end: vi.fn(() => { span._ended = true; }),
      isRecording: vi.fn(() => true),
      recordException: vi.fn(),
      updateName: vi.fn(),
      addLink: vi.fn(),
      addLinks: vi.fn(),
    };
    return span;
  }
  tracer.startSpan.mockImplementation((_name: string, _opts?: any) => {
    const span = makeFreshSpan(`${idx++}`);
    mockSpans.push(span);
    return span;
  });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('TracingManager (OTel API)', () => {

  // -------------------------------------------------------------------------
  // 1. startWorkflowTrace creates a real OTel span
  // -------------------------------------------------------------------------
  describe('startWorkflowTrace', () => {
    it('calls tracer.startSpan with workflow name and SERVER kind', async () => {
      const manager = new TracingManager(makeConfig());
      const result = await manager.startWorkflowTrace(
        'wf-001' as any,
        'exec-001' as any,
        'my-workflow'
      );

      const tracer = getMockTracer();
      expect(tracer.startSpan).toHaveBeenCalledTimes(1);
      const [spanName, spanOptions] = tracer.startSpan.mock.calls[0];
      expect(spanName).toBe('workflow my-workflow');
      expect(spanOptions?.kind).toBe(SpanKind.SERVER);
      expect(spanOptions?.attributes?.['workflow.id']).toBe('wf-001');
      expect(spanOptions?.attributes?.['execution.id']).toBe('exec-001');
      expect(result).not.toBeNull();
    });

    it('returns null when tracing is disabled', async () => {
      const manager = new TracingManager(makeConfig({ enabled: false }));
      const result = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'my-workflow');
      expect(result).toBeNull();
      expect(getMockTracer().startSpan).not.toHaveBeenCalled();
    });

    it('returns null when sampling rate is 0', async () => {
      const manager = new TracingManager(makeConfig({ samplingRate: 0 }));
      const result = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');
      expect(result).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // 2. startNodeSpan creates a child span
  // -------------------------------------------------------------------------
  describe('startNodeSpan (new signature)', () => {
    it('creates a child span with node.id and node.type attributes', async () => {
      const manager = new TracingManager(makeConfig());
      await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'my-workflow');

      const result = await manager.startNodeSpan('exec-001' as any, 'node-a', 'HttpRequestNode');

      const tracer = getMockTracer();
      expect(tracer.startSpan).toHaveBeenCalledTimes(2);
      const [spanName, spanOptions] = tracer.startSpan.mock.calls[1];
      expect(spanName).toBe('node node-a');
      expect(spanOptions?.kind).toBe(SpanKind.INTERNAL);
      expect(spanOptions?.attributes?.['node.id']).toBe('node-a');
      expect(spanOptions?.attributes?.['node.type']).toBe('HttpRequestNode');
      expect(result).not.toBeNull();
      expect(result?.nodeId).toBe('node-a');
      expect(result?.nodeType).toBe('HttpRequestNode');
    });

    it('returns null when tracing is disabled', async () => {
      const manager = new TracingManager(makeConfig({ enabled: false }));
      const result = await manager.startNodeSpan('exec-001' as any, 'node-a', 'HttpRequestNode');
      expect(result).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // 3. AI span carries gen_ai.* attributes
  // -------------------------------------------------------------------------
  describe('startAISpan (new signature)', () => {
    it('sets gen_ai.system, gen_ai.request.model, gen_ai.operation.name on the span', async () => {
      const manager = new TracingManager(makeConfig());
      await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');

      const result = await manager.startAISpan('exec-001' as any, 'openai', 'gpt-4o', 'chat');

      const tracer = getMockTracer();
      expect(tracer.startSpan).toHaveBeenCalledTimes(2);
      const [spanName, spanOptions] = tracer.startSpan.mock.calls[1];
      expect(spanName).toBe('openai.chat');
      expect(spanOptions?.kind).toBe(SpanKind.CLIENT);
      expect(spanOptions?.attributes?.['gen_ai.system']).toBe('openai');
      expect(spanOptions?.attributes?.['gen_ai.request.model']).toBe('gpt-4o');
      expect(spanOptions?.attributes?.['gen_ai.operation.name']).toBe('chat');
      expect(result).not.toBeNull();
    });

    it('returns null when tracing is disabled', async () => {
      const manager = new TracingManager(makeConfig({ enabled: false }));
      const result = await manager.startAISpan('exec-001' as any, 'anthropic', 'claude-3-opus', 'complete');
      expect(result).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // 4. recordAITokenUsage sets usage attributes
  // -------------------------------------------------------------------------
  describe('recordAITokenUsage', () => {
    it('sets gen_ai.usage.input_tokens and gen_ai.usage.output_tokens on active node span', async () => {
      const manager = new TracingManager(makeConfig());
      await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');
      await manager.startNodeSpan('exec-001' as any, 'ai-node', 'LlmNode');

      // mockSpans[0] = workflow span, mockSpans[1] = node span
      manager.recordAITokenUsage('exec-001' as any, 'ai-node', 150, 400);

      const nodeSpan = mockSpans[1];
      expect(nodeSpan.setAttributes).toHaveBeenCalledWith({
        'gen_ai.usage.input_tokens': 150,
        'gen_ai.usage.output_tokens': 400,
      });
    });
  });

  // -------------------------------------------------------------------------
  // 5. finishSpan ends the OTel span with correct status
  // -------------------------------------------------------------------------
  describe('finishSpan', () => {
    it('calls span.end() and setStatus(OK) on successful completion', async () => {
      const manager = new TracingManager(makeConfig());
      const ctx = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');
      expect(ctx).not.toBeNull();

      await manager.finishSpan(ctx!.spanId, { status: 'completed' });

      const workflowSpan = mockSpans[0];
      expect(workflowSpan.end).toHaveBeenCalledTimes(1);
      expect(workflowSpan._ended).toBe(true);
      expect(workflowSpan._status?.code).toBe(SpanStatusCode.OK);
    });

    it('calls span.recordException and setStatus(ERROR) on failure', async () => {
      const manager = new TracingManager(makeConfig());
      const ctx = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');
      const err = new Error('workflow failed');

      await manager.finishSpan(ctx!.spanId, { status: 'failed', error: err });

      const workflowSpan = mockSpans[0];
      expect(workflowSpan.recordException).toHaveBeenCalledWith(err);
      expect(workflowSpan._status?.code).toBe(SpanStatusCode.ERROR);
      expect(workflowSpan._ended).toBe(true);
    });

    it('does not throw when spanId does not exist', async () => {
      const manager = new TracingManager(makeConfig());
      await expect(manager.finishSpan('non-existent-id', { status: 'completed' })).resolves.toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // 6. No-op behavior — calls do not throw
  // -------------------------------------------------------------------------
  describe('noop behavior', () => {
    it('initialize() resolves without error', async () => {
      const manager = new TracingManager(makeConfig());
      await expect(manager.initialize()).resolves.toBeUndefined();
    });

    it('all span methods do not throw when disabled', async () => {
      const manager = new TracingManager(makeConfig({ enabled: false }));
      await expect(manager.startWorkflowTrace('wf' as any, 'ex' as any, 'wf')).resolves.toBeNull();
      await expect(manager.startNodeSpan('ex' as any, 'n', 'T')).resolves.toBeNull();
      await expect(manager.startAISpan('ex' as any, 'openai', 'gpt-4', 'chat')).resolves.toBeNull();
      await expect(manager.finishSpan('none', { status: 'completed' })).resolves.toBeUndefined();
      await expect(manager.shutdown()).resolves.toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // 7. getTracingStats reflects span counts
  // -------------------------------------------------------------------------
  describe('getTracingStats', () => {
    it('tracks totalSpans and completedSpans correctly', async () => {
      const manager = new TracingManager(makeConfig());

      const wfCtx = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');
      const stats1 = manager.getTracingStats();
      expect(stats1.totalSpans).toBe(1);
      expect(stats1.activeSpans).toBe(1);
      expect(stats1.completedSpans).toBe(0);

      await manager.finishSpan(wfCtx!.spanId, { status: 'completed' });
      const stats2 = manager.getTracingStats();
      expect(stats2.completedSpans).toBe(1);
      expect(stats2.activeSpans).toBe(0);
    });

    it('tracks errorSpans on failure', async () => {
      const manager = new TracingManager(makeConfig());
      const ctx = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');
      await manager.finishSpan(ctx!.spanId, { status: 'failed' });

      const stats = manager.getTracingStats();
      expect(stats.errorSpans).toBe(1);
      expect(stats.completedSpans).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Legacy startAISpan signature (model, operation, parentSpan)
  // -------------------------------------------------------------------------
  describe('startAISpan (legacy signature)', () => {
    it('sets gen_ai attributes using legacy (model, operation, parentSpan) signature', async () => {
      const manager = new TracingManager(makeConfig());
      const wfCtx = await manager.startWorkflowTrace('wf-001' as any, 'exec-001' as any, 'wf');

      // Cast to `any` to call the overloaded legacy signature
      const aiCtx = await (manager as any).startAISpan('claude-3-opus', 'complete', wfCtx!);

      const tracer = getMockTracer();
      expect(tracer.startSpan).toHaveBeenCalledTimes(2);
      const [spanName, spanOptions] = tracer.startSpan.mock.calls[1];
      expect(spanName).toBe('anthropic.complete');
      expect(spanOptions?.attributes?.['gen_ai.system']).toBe('anthropic');
      expect(spanOptions?.attributes?.['gen_ai.request.model']).toBe('claude-3-opus');
      expect(aiCtx).not.toBeNull();
    });
  });
});

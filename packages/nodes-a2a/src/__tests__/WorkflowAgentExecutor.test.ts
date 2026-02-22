import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ExecutionEventBus, RequestContext, TaskStatusUpdateEvent } from '@a2a-js/sdk/server';
import type { Task, Message } from '@a2a-js/sdk';
import { WorkflowAgentExecutor } from '../WorkflowAgentExecutor';

// Minimal engine interface — only what WorkflowAgentExecutor needs
interface MockEngine {
  executeWorkflow: (workflow: unknown, inputs: Record<string, unknown>) => Promise<unknown>;
}

function createMockEventBus(): ExecutionEventBus {
  return {
    publish: vi.fn(),
    finished: vi.fn(),
    on: vi.fn().mockReturnThis(),
    off: vi.fn().mockReturnThis(),
    once: vi.fn().mockReturnThis(),
    removeAllListeners: vi.fn().mockReturnThis(),
  };
}

function createMockEngine(): MockEngine {
  return {
    executeWorkflow: vi.fn().mockResolvedValue({ status: 'completed' }),
  };
}

function createRequestContext(textContent?: string): RequestContext {
  const parts = textContent !== undefined
    ? [{ kind: 'text' as const, text: textContent }]
    : [];

  return {
    taskId: 'test-task-id',
    contextId: 'test-context-id',
    userMessage: {
      kind: 'message' as const,
      role: 'user' as const,
      parts,
      messageId: 'msg-001',
    } satisfies Message,
  } as RequestContext;
}

function getPublishedStatusEvent(eventBus: ExecutionEventBus): TaskStatusUpdateEvent | undefined {
  const publish = eventBus.publish as ReturnType<typeof vi.fn>;
  for (const call of publish.mock.calls) {
    const event = call[0] as Record<string, unknown>;
    if (event.kind === 'status-update') {
      return event as unknown as TaskStatusUpdateEvent;
    }
  }
  return undefined;
}

describe('WorkflowAgentExecutor', () => {
  let engine: MockEngine;
  let eventBus: ExecutionEventBus;

  beforeEach(() => {
    engine = createMockEngine();
    eventBus = createMockEventBus();
  });

  it('publishes failed status when message has no text part', async () => {
    const executor = new WorkflowAgentExecutor(engine);
    const ctx = createRequestContext(); // no parts

    await executor.execute(ctx, eventBus);

    const statusEvent = getPublishedStatusEvent(eventBus);
    expect(statusEvent).toBeDefined();
    expect(statusEvent?.status.state).toBe('failed');
    expect(eventBus.finished).toHaveBeenCalledOnce();
  });

  it('publishes failed status when text part is not valid JSON', async () => {
    const executor = new WorkflowAgentExecutor(engine);
    const ctx = createRequestContext('not json at all');

    await executor.execute(ctx, eventBus);

    const statusEvent = getPublishedStatusEvent(eventBus);
    expect(statusEvent?.status.state).toBe('failed');
    expect(eventBus.finished).toHaveBeenCalledOnce();
  });

  it('publishes failed status when JSON does not match Zod schema (missing workflowId)', async () => {
    const executor = new WorkflowAgentExecutor(engine);
    const ctx = createRequestContext('{"unknown": true}');

    await executor.execute(ctx, eventBus);

    const statusEvent = getPublishedStatusEvent(eventBus);
    expect(statusEvent?.status.state).toBe('failed');
    expect(eventBus.finished).toHaveBeenCalledOnce();
  });

  it('publishes failed status when workflowId contains path traversal characters (A2A-06)', async () => {
    const executor = new WorkflowAgentExecutor(engine);
    const ctx = createRequestContext('{"workflowId": "../../etc/passwd"}');

    await executor.execute(ctx, eventBus);

    const statusEvent = getPublishedStatusEvent(eventBus);
    expect(statusEvent?.status.state).toBe('failed');
    // Engine must NOT have been called
    expect(engine.executeWorkflow).not.toHaveBeenCalled();
    expect(eventBus.finished).toHaveBeenCalledOnce();
  });

  it('calls engine.executeWorkflow on valid input and publishes completed status', async () => {
    const executor = new WorkflowAgentExecutor(engine);
    const ctx = createRequestContext('{"workflowId": "my-workflow", "inputs": {"key": "value"}}');

    await executor.execute(ctx, eventBus);

    expect(engine.executeWorkflow).toHaveBeenCalledOnce();
    const statusEvent = getPublishedStatusEvent(eventBus);
    expect(statusEvent?.status.state).toBe('completed');
    expect(eventBus.finished).toHaveBeenCalledOnce();
  });

  it('publishes failed status when engine.executeWorkflow throws', async () => {
    engine.executeWorkflow = vi.fn().mockRejectedValue(new Error('Engine exploded'));
    const executor = new WorkflowAgentExecutor(engine);
    const ctx = createRequestContext('{"workflowId": "my-workflow"}');

    await executor.execute(ctx, eventBus);

    const statusEvent = getPublishedStatusEvent(eventBus);
    expect(statusEvent?.status.state).toBe('failed');
    expect(eventBus.finished).toHaveBeenCalledOnce();
  });

  it('always calls eventBus.finished() in cancelTask', async () => {
    const executor = new WorkflowAgentExecutor(engine);

    await executor.cancelTask('task-123', eventBus);

    expect(eventBus.finished).toHaveBeenCalledOnce();
  });
});

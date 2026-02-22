import { z } from 'zod';
import type { AgentExecutor, ExecutionEventBus, RequestContext } from '@a2a-js/sdk/server';
import type { TaskStatusUpdateEvent } from '@a2a-js/sdk';

/**
 * Minimal engine interface — only what WorkflowAgentExecutor needs.
 * Using a structural type instead of importing WorkflowEngine to keep
 * the dependency surface minimal and enable clean unit testing.
 */
interface IWorkflowEngine {
  executeWorkflow(workflow: unknown, inputs: Record<string, unknown>): Promise<unknown>;
}

/**
 * Zod schema for A2A task input validation (A2A-06 prompt injection guard).
 *
 * The workflowId regex /^[a-zA-Z0-9_-]+$/ prevents:
 * - Path traversal (../../etc/passwd)
 * - Shell injection (workflow; rm -rf /)
 * - Any non-alphanumeric characters except underscore and hyphen
 */
const taskInputSchema = z.object({
  workflowId: z.string().min(1).max(256).regex(/^[a-zA-Z0-9_-]+$/),
  inputs: z.record(z.string(), z.unknown()).optional(),
});

type TaskInput = z.infer<typeof taskInputSchema>;

/**
 * WorkflowAgentExecutor implements the A2A AgentExecutor interface.
 *
 * Responsibilities:
 * 1. Extract the first text part from the inbound A2A message
 * 2. Parse and validate the text as JSON against taskInputSchema (Zod boundary)
 * 3. On validation success: call engine.executeWorkflow and publish 'completed'
 * 4. On any failure: publish 'failed' TaskStatusUpdateEvent
 * 5. Always call eventBus.finished() via try/finally (prevents SSE hangs)
 */
export class WorkflowAgentExecutor implements AgentExecutor {
  private readonly engine: IWorkflowEngine;

  constructor(engine: IWorkflowEngine) {
    this.engine = engine;
  }

  async execute(requestContext: RequestContext, eventBus: ExecutionEventBus): Promise<void> {
    try {
      const parsed = this.parseAndValidate(requestContext);
      if (!parsed.success) {
        this.publishFailed(requestContext, eventBus, parsed.error);
        return;
      }

      try {
        await this.engine.executeWorkflow(
          { id: parsed.data.workflowId },
          parsed.data.inputs ?? {},
        );
        this.publishCompleted(requestContext, eventBus);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Workflow execution failed';
        this.publishFailed(requestContext, eventBus, message);
      }
    } finally {
      eventBus.finished();
    }
  }

  async cancelTask(taskId: string, eventBus: ExecutionEventBus): Promise<void> {
    try {
      const cancelledEvent: TaskStatusUpdateEvent = {
        kind: 'status-update',
        taskId,
        contextId: taskId,
        final: true,
        status: {
          state: 'canceled',
          timestamp: new Date().toISOString(),
        },
      };
      eventBus.publish(cancelledEvent);
    } finally {
      eventBus.finished();
    }
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private parseAndValidate(
    requestContext: RequestContext,
  ): { success: true; data: TaskInput } | { success: false; error: string } {
    const parts = requestContext.userMessage.parts;

    // Find the first text part
    const textPart = parts.find(
      (p): p is { kind: 'text'; text: string } => p.kind === 'text',
    );

    if (!textPart) {
      return { success: false, error: 'No text part found in message' };
    }

    // Parse JSON
    let parsed: unknown;
    try {
      parsed = JSON.parse(textPart.text);
    } catch {
      return { success: false, error: 'Message text is not valid JSON' };
    }

    // Validate with Zod
    const result = taskInputSchema.safeParse(parsed);
    if (!result.success) {
      return { success: false, error: result.error.message };
    }

    return { success: true, data: result.data };
  }

  private publishCompleted(requestContext: RequestContext, eventBus: ExecutionEventBus): void {
    const event: TaskStatusUpdateEvent = {
      kind: 'status-update',
      taskId: requestContext.taskId,
      contextId: requestContext.contextId,
      final: true,
      status: {
        state: 'completed',
        timestamp: new Date().toISOString(),
      },
    };
    eventBus.publish(event);
  }

  private publishFailed(
    requestContext: RequestContext,
    eventBus: ExecutionEventBus,
    reason: string,
  ): void {
    const event: TaskStatusUpdateEvent = {
      kind: 'status-update',
      taskId: requestContext.taskId,
      contextId: requestContext.contextId,
      final: true,
      status: {
        state: 'failed',
        timestamp: new Date().toISOString(),
      },
    };
    eventBus.publish(event);
    void reason; // logged for future observability hook
  }
}

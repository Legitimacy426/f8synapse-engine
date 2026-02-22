import type { INodeImplementation } from '@f8synapse/engine';
import type { NodeContext, NodeResult } from '@f8synapse/engine';
import type { TenantContext } from '@f8synapse/engine';

export interface WaitForApprovalConfig {
  /** Human-readable description of what needs to be approved */
  prompt?: string;
  /** Optional timeout for the approval in milliseconds (not enforced by node itself) */
  timeoutMs?: number;
}

/**
 * WaitForApprovalNode — human-in-the-loop pause node
 *
 * Suspends workflow execution at this node until an external system (or person)
 * resumes it via resumeFromCheckpoint. Returns waiting:true which the
 * ExecutionOrchestrator detects to set execution.status = 'paused'.
 *
 * Token-to-execution mapping is stored durably via tenantContext.store.addAuditEntry
 * (IExecutionStore), NOT via tenantContext.storage (IStorageAdapter, which is file-ops).
 *
 * An approval.requested event is also published via tenantContext.eventBus so that
 * external systems (notification services, dashboards, etc.) can react to the request.
 *
 * @implements INodeImplementation
 */
export class WaitForApprovalNode implements INodeImplementation {
  readonly type = 'wait_for_approval';

  async execute(
    config: WaitForApprovalConfig,
    context: NodeContext,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const token = crypto.randomUUID();
    const prompt = config.prompt ?? 'Approval required';

    // Store token → execution mapping durably via audit trail (TRG-04)
    // Uses tenantContext.store (IExecutionStore), NOT tenantContext.storage (IStorageAdapter)
    if (tenantContext?.store?.addAuditEntry) {
      await tenantContext.store.addAuditEntry({
        id: crypto.randomUUID(),
        executionId: context.executionId,
        timestamp: Date.now(),
        eventType: 'approval_requested',
        details: {
          token,
          nodeId: context.executionId,
          prompt,
          metadata: {
            token,
            nodeId: context.executionId,
            prompt,
          },
        },
      });
    }

    // Publish approval request event via IEventBus (TRG-03)
    if (tenantContext?.eventBus) {
      await tenantContext.eventBus.publish('approval.requested', {
        token,
        executionId: context.executionId,
        nodeId: context.executionId,
        prompt,
      });
    }

    // Return waiting signal — ExecutionOrchestrator detects this and sets status='paused'
    return {
      success: true,
      data: {
        approvalToken: token,
        waiting: true,
        prompt,
      },
    };
  }

  validate(config: WaitForApprovalConfig): { valid: boolean; errors: string[] } {
    return { valid: true, errors: [] };
  }
}

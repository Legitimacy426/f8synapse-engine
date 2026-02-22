import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WaitForApprovalNode } from '../nodes/workflow/WaitForApprovalNode';
import type { NodeContext } from '@f8synapse/engine';
import type { TenantContext } from '@f8synapse/engine';

// UUID regex for validation
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const makeContext = (): NodeContext => ({
  workflowId: 'wf-test-01',
  executionId: 'exec-test-01',
  variables: {},
  previousResults: {},
});

describe('WaitForApprovalNode', () => {
  let node: WaitForApprovalNode;

  beforeEach(() => {
    node = new WaitForApprovalNode();
  });

  it('has type === wait_for_approval', () => {
    expect(node.type).toBe('wait_for_approval');
  });

  it('returns success:true with approvalToken and waiting:true', async () => {
    const result = await node.execute({}, makeContext());

    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect(result.data.waiting).toBe(true);
    expect(typeof result.data.approvalToken).toBe('string');
  });

  it('returns a valid UUID as the approval token', async () => {
    const result = await node.execute({}, makeContext());

    expect(result.data.approvalToken).toMatch(UUID_REGEX);
  });

  it('flows the config prompt into result data', async () => {
    const result = await node.execute({ prompt: 'Please review this expense' }, makeContext());

    expect(result.data.prompt).toBe('Please review this expense');
  });

  it('uses default prompt when not provided', async () => {
    const result = await node.execute({}, makeContext());

    expect(result.data.prompt).toBe('Approval required');
  });

  it('calls store.addAuditEntry with eventType approval_requested and correct payload', async () => {
    const addAuditEntry = vi.fn().mockResolvedValue({ success: true });
    const tenantContext: Partial<TenantContext> = {
      tenantId: 'tenant-01',
      store: {
        addAuditEntry,
        // Satisfy IExecutionStore interface minimally — other methods not called
        save: vi.fn(),
        saveWorkflow: vi.fn(),
        update: vi.fn(),
        load: vi.fn(),
        getWorkflow: vi.fn(),
        list: vi.fn(),
        delete: vi.fn(),
        saveCheckpoint: vi.fn(),
        getCheckpoints: vi.fn(),
        getAuditTrail: vi.fn(),
        batch: vi.fn(),
        getStats: vi.fn(),
        cleanup: vi.fn(),
        initialize: vi.fn(),
        close: vi.fn(),
      } as any,
    };

    const result = await node.execute({ prompt: 'Review contract' }, makeContext(), tenantContext as TenantContext);

    expect(addAuditEntry).toHaveBeenCalledOnce();
    const callArg = addAuditEntry.mock.calls[0][0];
    expect(callArg.eventType).toBe('approval_requested');
    expect(callArg.executionId).toBe('exec-test-01');
    // The token in the audit entry must match the token returned
    expect(callArg.details.token).toBe(result.data.approvalToken);
  });

  it('calls eventBus.publish with approval.requested topic and correct payload', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const tenantContext: Partial<TenantContext> = {
      tenantId: 'tenant-01',
      eventBus: {
        publish,
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
      } as any,
    };

    const result = await node.execute({ prompt: 'Approve request' }, makeContext(), tenantContext as TenantContext);

    expect(publish).toHaveBeenCalledOnce();
    const [topic, payload] = publish.mock.calls[0];
    expect(topic).toBe('approval.requested');
    expect(payload.token).toBe(result.data.approvalToken);
    expect(payload.executionId).toBe('exec-test-01');
    expect(payload.prompt).toBe('Approve request');
  });

  it('succeeds without throwing when store and eventBus are not provided', async () => {
    const result = await node.execute({ prompt: 'No context test' }, makeContext());

    expect(result.success).toBe(true);
    expect(result.data.approvalToken).toMatch(UUID_REGEX);
    expect(result.data.waiting).toBe(true);
  });

  it('validate() always returns valid:true with no errors', () => {
    const validation = node.validate({ prompt: 'Some prompt' });

    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
  });
});

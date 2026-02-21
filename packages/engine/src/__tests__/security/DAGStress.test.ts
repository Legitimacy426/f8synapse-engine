/**
 * DAG parallel execution stress tests.
 *
 * Verifies that:
 * 1. 50 concurrent parallel branches complete without state corruption
 * 2. `last_result` from one branch does not leak into another branch's context
 *    (selective merge pattern — only nodeId_result is propagated, not last_result)
 * 3. Each branch result is correctly isolated in execution.results
 *
 * Coverage target: REL-03 / 01-02 — selective variable merge after parallel
 * branches, no last-writer-wins race condition.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { ExecutionOrchestrator } from '../../engine/ExecutionOrchestrator';
import { NodeRegistry, INodeImplementation } from '../../engine/NodeRegistry';
import { WorkflowDefinition, WorkflowExecution } from '../../types/node';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createRegistry(): NodeRegistry {
  const registry = new NodeRegistry();

  // A simple node that records its own nodeId in the result
  const branchNode: INodeImplementation = {
    type: 'branch',
    execute: async (config: Record<string, any>) => {
      return {
        success: true,
        data: { branchValue: config.branchValue, computed: config.branchValue * 2 },
      };
    },
  };

  registry.register(branchNode);
  return registry;
}

function createExecution(workflowId = 'stress-wf'): WorkflowExecution {
  return {
    id: 'exec-stress-1',
    workflowId,
    status: 'running',
    startedAt: Date.now(),
    results: {},
    variables: {},
  };
}

function createParallelWorkflow(branchCount: number): WorkflowDefinition {
  const nodes: WorkflowDefinition['nodes'] = {};

  for (let i = 0; i < branchCount; i++) {
    const nodeId = `branch_${i}`;
    nodes[nodeId] = {
      id: nodeId,
      type: 'branch',
      config: { branchValue: i },
      // No 'next' — all branches are independent (DAG with no edges)
    };
  }

  return {
    name: 'stress-test',
    version: '1.0.0',
    startNode: 'branch_0',
    nodes,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DAG parallel execution stress (REL-03 / 01-02)', () => {
  let registry: NodeRegistry;

  beforeEach(() => {
    registry = createRegistry();
  });

  it('1 - 50 concurrent parallel branches complete without state corruption', async () => {
    const BRANCH_COUNT = 50;
    const workflow = createParallelWorkflow(BRANCH_COUNT);
    const execution = createExecution();

    const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);
    await orchestrator.executeWorkflow(workflow, execution);

    // All 50 branches must have executed and stored their results
    expect(execution.status).toBe('running'); // status not changed by orchestrator — caller sets it
    const resultKeys = Object.keys(execution.results);
    expect(resultKeys.length).toBe(BRANCH_COUNT);

    // Each branch result must have the correct computed value
    for (let i = 0; i < BRANCH_COUNT; i++) {
      const nodeId = `branch_${i}`;
      expect(execution.results[nodeId]).toBeDefined();
      expect(execution.results[nodeId].success).toBe(true);
      expect(execution.results[nodeId].data.branchValue).toBe(i);
      expect(execution.results[nodeId].data.computed).toBe(i * 2);
    }
  });

  it('2 - last_result does not leak between parallel branches', async () => {
    // With 50 branches executing concurrently, if last_result were merged
    // naively, the final value would be unpredictable (last-writer-wins).
    // The selective merge only copies nodeId_result per branch, not last_result.
    const BRANCH_COUNT = 50;
    const workflow = createParallelWorkflow(BRANCH_COUNT);
    const execution = createExecution();

    const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);
    await orchestrator.executeWorkflow(workflow, execution);

    // Verify that scoped variables are present for all branches
    for (let i = 0; i < BRANCH_COUNT; i++) {
      const scopedKey = `branch_${i}_result`;
      expect(execution.variables[scopedKey]).toBeDefined();
      expect(execution.variables[scopedKey].branchValue).toBe(i);
    }

    // last_result is NOT guaranteed to be any particular branch's result.
    // The key guarantee is that last_result does NOT contaminate branch_N_result.
    // (If last_result were erroneously merged, it might overwrite branch-specific vars)
    for (let i = 0; i < BRANCH_COUNT; i++) {
      const scopedKey = `branch_${i}_result`;
      // Each branch's scoped variable must equal its own output
      expect(execution.variables[scopedKey].branchValue).toBe(i);
      expect(execution.variables[scopedKey].computed).toBe(i * 2);
    }
  });

  it('3 - all 50 branch results are isolated — no cross-branch data contamination', async () => {
    // Ensure that branch_X result data does not appear in branch_Y result
    const BRANCH_COUNT = 50;
    const workflow = createParallelWorkflow(BRANCH_COUNT);
    const execution = createExecution();

    const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);
    await orchestrator.executeWorkflow(workflow, execution);

    // Verify isolation: branch_i.data.branchValue must equal i (not some other branch's value)
    for (let i = 0; i < BRANCH_COUNT; i++) {
      const nodeId = `branch_${i}`;
      const result = execution.results[nodeId];

      expect(result).toBeDefined();
      expect(result.success).toBe(true);

      // branchValue must be the index i — not any other branch's value
      expect(result.data.branchValue).toBe(i);
      expect(result.data.computed).toBe(i * 2);

      // Ensure this result hasn't been overwritten with another branch's data
      expect(result.data.branchValue).not.toBe(i + 1);
      if (i > 0) {
        expect(result.data.branchValue).not.toBe(i - 1);
      }
    }
  });
});

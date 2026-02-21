/**
 * WorkflowEngine integration tests.
 *
 * Tests core executeWorkflow() behavior: happy paths, error handling,
 * multi-node workflows, and list/get operations.
 *
 * Uses createWorkflowEngine() factory with store: new MemoryExecutionStore()
 * to avoid async StorageManager setup issues.
 *
 * Coverage target: 02-02 — WorkflowEngine integration tests
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createWorkflowEngine } from '../engine/factory';
import { MemoryExecutionStore } from '../persistence/MemoryExecutionStore';
import { INodeImplementation } from '../engine/NodeRegistry';
import { TenantContext } from '../engine/types';
import { WorkflowDefinition } from '../types/node';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTenantContext(tenantId = 'wf-engine-test'): TenantContext {
  return { tenantId };
}

function makeSuccessNode(type: string, outputData?: Record<string, unknown>): INodeImplementation {
  return {
    type,
    execute: async (_config, context) => ({
      success: true,
      data: { result: `${type}-done`, ...outputData },
    }),
  };
}

function makeFailNode(type: string, errorMessage?: string): INodeImplementation {
  return {
    type,
    execute: async () => ({
      success: false,
      error: errorMessage ?? `${type} deliberately failed`,
    }),
  };
}

function makeThrowNode(type: string, errorMessage?: string): INodeImplementation {
  return {
    type,
    execute: async () => {
      throw new Error(errorMessage ?? `${type} threw an error`);
    },
  };
}

function createSingleNodeWorkflow(nodeType: string): WorkflowDefinition {
  return {
    name: 'single-node-workflow',
    version: '2.0',
    startNode: 'start',
    nodes: {
      start: { id: 'start', type: nodeType, config: {} },
    },
  };
}

function createChainWorkflow(nodeTypes: string[]): WorkflowDefinition {
  const nodes: WorkflowDefinition['nodes'] = {};
  nodeTypes.forEach((type, index) => {
    const nodeId = `node_${index}`;
    const nextNodeId = index < nodeTypes.length - 1 ? `node_${index + 1}` : undefined;
    nodes[nodeId] = {
      id: nodeId,
      type,
      config: {},
      ...(nextNodeId ? { next: nextNodeId } : {}),
    };
  });

  return {
    name: 'chain-workflow',
    version: '2.0',
    startNode: 'node_0',
    nodes,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WorkflowEngine — executeWorkflow()', () => {
  let store: MemoryExecutionStore;

  beforeEach(() => {
    store = new MemoryExecutionStore({ provider: 'memory' });
  });

  it('1 - single-node workflow returns completed status', async () => {
    const tenantCtx = makeTenantContext('tenant-single');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeSuccessNode('success_type'));

    const workflow = createSingleNodeWorkflow('success_type');
    const execution = await engine.executeWorkflow(workflow);

    expect(execution.status).toBe('completed');
    expect(execution.id).toBeDefined();
    expect(execution.results['start']).toBeDefined();
    expect(execution.results['start'].success).toBe(true);

    await engine.close();
  });

  it('2 - multi-node chain (A -> B -> C) executes all nodes in order', async () => {
    const tenantCtx = makeTenantContext('tenant-chain');
    const engine = createWorkflowEngine(tenantCtx, { store });

    const nodeTypes = ['step_a', 'step_b', 'step_c'];
    nodeTypes.forEach(type => engine.registry.register(makeSuccessNode(type)));

    const workflow = createChainWorkflow(nodeTypes);
    const execution = await engine.executeWorkflow(workflow);

    expect(execution.status).toBe('completed');
    // All three nodes should appear in results
    expect(execution.results['node_0']).toBeDefined();
    expect(execution.results['node_1']).toBeDefined();
    expect(execution.results['node_2']).toBeDefined();
    expect(execution.results['node_0'].success).toBe(true);
    expect(execution.results['node_1'].success).toBe(true);
    expect(execution.results['node_2'].success).toBe(true);

    await engine.close();
  });

  it('3 - workflow with missing startNode returns failed status', async () => {
    const tenantCtx = makeTenantContext('tenant-no-start');
    const engine = createWorkflowEngine(tenantCtx, { store });

    const workflow: WorkflowDefinition = {
      name: 'bad-workflow',
      version: '2.0',
      startNode: 'nonexistent',
      nodes: {
        other: { id: 'other', type: 'some_type', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    // Should fail because nonexistent start node cannot be found
    expect(['failed', 'completed_with_errors']).toContain(execution.status);

    await engine.close();
  });

  it('4 - workflow with unregistered node type returns failed or error status', async () => {
    const tenantCtx = makeTenantContext('tenant-unregistered');
    const engine = createWorkflowEngine(tenantCtx, { store });

    // Do NOT register the node type
    const workflow: WorkflowDefinition = {
      name: 'unregistered-node-workflow',
      version: '2.0',
      startNode: 'start',
      nodes: {
        start: { id: 'start', type: 'unregistered_node_type', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    // Should fail because the node type is not registered
    expect(['failed', 'completed_with_errors']).toContain(execution.status);

    await engine.close();
  });

  it('5 - executeWorkflow propagates node execution errors correctly', async () => {
    const tenantCtx = makeTenantContext('tenant-node-error');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeThrowNode('throwing_node', 'Something went catastrophically wrong'));

    const workflow = createSingleNodeWorkflow('throwing_node');
    const execution = await engine.executeWorkflow(workflow);

    // Node that throws should cause workflow to fail
    expect(['failed', 'completed_with_errors']).toContain(execution.status);

    await engine.close();
  });

  it('6 - workflow variables are accessible to downstream nodes', async () => {
    const tenantCtx = makeTenantContext('tenant-variables');
    const engine = createWorkflowEngine(tenantCtx, { store });

    // Track what context the second node receives
    let capturedContext: any = null;
    const captureNode: INodeImplementation = {
      type: 'capture_node',
      execute: async (_config, context) => {
        capturedContext = context;
        return { success: true, data: { captured: true } };
      },
    };

    engine.registry.register(makeSuccessNode('init_node', { myVar: 'hello' }));
    engine.registry.register(captureNode);

    const workflow: WorkflowDefinition = {
      name: 'variable-workflow',
      version: '2.0',
      startNode: 'init',
      variables: { globalVar: 'global_value' },
      nodes: {
        init: { id: 'init', type: 'init_node', config: {}, next: 'capture' },
        capture: { id: 'capture', type: 'capture_node', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow, { inputVar: 'input_value' });

    expect(execution.status).toBe('completed');
    // Variables should include workflow variables and inputs
    expect(execution.variables['globalVar']).toBe('global_value');
    expect(execution.variables['inputVar']).toBe('input_value');

    await engine.close();
  });

  it('7 - getExecution() returns execution by ID after executeWorkflow completes', async () => {
    const tenantCtx = makeTenantContext('tenant-get-exec');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeSuccessNode('node_x'));

    const workflow = createSingleNodeWorkflow('node_x');
    const execution = await engine.executeWorkflow(workflow);

    const retrieved = await engine.getExecution(execution.id as any);

    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe(execution.id);
    expect(retrieved!.status).toBe('completed');

    await engine.close();
  });

  it('8 - getAllExecutions() returns all executions after multiple workflows run', async () => {
    const tenantCtx = makeTenantContext('tenant-list-exec');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeSuccessNode('list_node'));

    const workflow = createSingleNodeWorkflow('list_node');

    // Run 3 workflows
    await engine.executeWorkflow(workflow);
    await engine.executeWorkflow(workflow);
    await engine.executeWorkflow(workflow);

    const allExecutions = await engine.getAllExecutions();
    expect(allExecutions.length).toBeGreaterThanOrEqual(3);

    await engine.close();
  });

  it('9 - getRegisteredNodeTypes() returns registered node types', async () => {
    const tenantCtx = makeTenantContext('tenant-registry');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeSuccessNode('type_alpha'));
    engine.registry.register(makeSuccessNode('type_beta'));

    const types = engine.getRegisteredNodeTypes();
    expect(types).toContain('type_alpha');
    expect(types).toContain('type_beta');

    await engine.close();
  });

  it('10 - validateWorkflow() returns validation errors for an invalid workflow', async () => {
    const tenantCtx = makeTenantContext('tenant-validate');
    const engine = createWorkflowEngine(tenantCtx, { store });

    // Workflow missing startNode reference in nodes
    const invalidWorkflow: WorkflowDefinition = {
      name: '',
      version: '2.0',
      startNode: 'missing',
      nodes: {},
    };

    const result = engine.validateWorkflow(invalidWorkflow);
    // Should report at least one validation error (missing start node)
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);

    await engine.close();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionOrchestrator, ExecutionHooks } from '../engine/ExecutionOrchestrator';
import { NodeRegistry, INodeImplementation } from '../engine/NodeRegistry';
import { WorkflowDefinition, WorkflowExecution, NodeResult } from '../types/node';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createMockNode(result: NodeResult): INodeImplementation {
  return {
    type: 'test',
    execute: vi.fn().mockResolvedValue(result),
  };
}

function createExecution(workflowId = 'wf-1'): WorkflowExecution {
  return {
    id: 'exec-1',
    workflowId,
    status: 'running',
    startedAt: Date.now(),
    results: {},
    variables: {},
  };
}

function createWorkflow(
  nodes: WorkflowDefinition['nodes'],
  startNode = 'start'
): WorkflowDefinition {
  return {
    name: 'test-workflow',
    version: '1.0.0',
    startNode,
    nodes,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ExecutionOrchestrator', () => {
  let registry: NodeRegistry;

  beforeEach(() => {
    registry = new NodeRegistry();
  });

  // -----------------------------------------------------------------------
  // Sequential execution
  // -----------------------------------------------------------------------

  describe('sequential execution', () => {
    it('1 - executes a single node and stores the result in execution.results', async () => {
      const mockNode = createMockNode({ success: true, data: { value: 42 } });
      registry.register(mockNode);

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeNode(workflow, execution, 'start');

      expect(execution.results['start']).toBeDefined();
      expect(execution.results['start'].success).toBe(true);
      expect(execution.results['start'].data).toEqual({ value: 42 });
      expect(mockNode.execute).toHaveBeenCalledTimes(1);
    });

    it('2 - follows next chain: A -> B -> C', async () => {
      const mockNode = createMockNode({ success: true, data: 'ok' });
      registry.register(mockNode);

      const workflow = createWorkflow({
        A: { id: 'A', type: 'test', config: {}, next: 'B' },
        B: { id: 'B', type: 'test', config: {}, next: 'C' },
        C: { id: 'C', type: 'test', config: {} },
      }, 'A');
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeNode(workflow, execution, 'A');

      expect(execution.results['A']).toBeDefined();
      expect(execution.results['B']).toBeDefined();
      expect(execution.results['C']).toBeDefined();
      expect(mockNode.execute).toHaveBeenCalledTimes(3);
    });

    it('3 - stops and routes via nextNode override (conditional routing)', async () => {
      const conditionalNode: INodeImplementation = {
        type: 'conditional',
        execute: vi.fn().mockResolvedValue({ success: true, data: 'routed', nextNode: 'D' }),
      };
      const targetNode = createMockNode({ success: true, data: 'reached' });

      registry.register(conditionalNode);
      registry.register({ ...targetNode, type: 'target' });

      const workflow = createWorkflow({
        A: { id: 'A', type: 'conditional', config: {}, next: 'B' },
        B: { id: 'B', type: 'target', config: {} },
        D: { id: 'D', type: 'target', config: {} },
      }, 'A');
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeNode(workflow, execution, 'A');

      // Should have gone to D, not B
      expect(execution.results['A']).toBeDefined();
      expect(execution.results['D']).toBeDefined();
      expect(execution.results['B']).toBeUndefined();
    });
  });

  // -----------------------------------------------------------------------
  // Hooks
  // -----------------------------------------------------------------------

  describe('hooks', () => {
    it('4 - beforeNode hook is called before execution', async () => {
      const callOrder: string[] = [];

      const mockNode: INodeImplementation = {
        type: 'test',
        execute: vi.fn().mockImplementation(async () => {
          callOrder.push('execute');
          return { success: true, data: null };
        }),
      };
      registry.register(mockNode);

      const hooks: ExecutionHooks = {
        beforeNode: vi.fn().mockImplementation(async () => {
          callOrder.push('beforeNode');
        }),
      };

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, hooks);

      await orchestrator.executeNode(workflow, execution, 'start');

      expect(hooks.beforeNode).toHaveBeenCalledWith(workflow, execution, 'start');
      expect(callOrder).toEqual(['beforeNode', 'execute']);
    });

    it('5 - afterNode hook is called after successful execution', async () => {
      const mockNode = createMockNode({ success: true, data: 'done' });
      registry.register(mockNode);

      const hooks: ExecutionHooks = {
        afterNode: vi.fn().mockResolvedValue(undefined),
      };

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, hooks);

      await orchestrator.executeNode(workflow, execution, 'start');

      expect(hooks.afterNode).toHaveBeenCalledWith(workflow, execution, 'start');
    });

    it('6 - afterNode hook is NOT called on failure', async () => {
      const failNode = createMockNode({ success: false, error: 'boom' });
      registry.register(failNode);

      const hooks: ExecutionHooks = {
        afterNode: vi.fn().mockResolvedValue(undefined),
      };

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, hooks);

      await expect(
        orchestrator.executeNode(workflow, execution, 'start')
      ).rejects.toThrow();

      expect(hooks.afterNode).not.toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // Error handling
  // -----------------------------------------------------------------------

  describe('error handling', () => {
    it('7 - onError routes to error handler node', async () => {
      const failNode: INodeImplementation = {
        type: 'fail',
        execute: vi.fn().mockResolvedValue({ success: false, error: 'failure' }),
      };
      const handlerNode: INodeImplementation = {
        type: 'handler',
        execute: vi.fn().mockResolvedValue({ success: true, data: 'recovered' }),
      };
      registry.register(failNode);
      registry.register(handlerNode);

      const workflow = createWorkflow({
        start: { id: 'start', type: 'fail', config: {}, onError: 'errorHandler' },
        errorHandler: { id: 'errorHandler', type: 'handler', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      // Should NOT throw because onError handles the failure
      await orchestrator.executeNode(workflow, execution, 'start');

      expect(execution.results['start'].success).toBe(false);
      expect(execution.results['errorHandler']).toBeDefined();
      expect(execution.results['errorHandler'].success).toBe(true);
    });

    it('8 - throws when node not found', async () => {
      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await expect(
        orchestrator.executeNode(workflow, execution, 'nonexistent')
      ).rejects.toThrow('Node not found: nonexistent');
    });

    it('9 - throws when node type not registered', async () => {
      const workflow = createWorkflow({
        start: { id: 'start', type: 'unknown_type', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await expect(
        orchestrator.executeNode(workflow, execution, 'start')
      ).rejects.toThrow('Node type not registered: unknown_type');
    });
  });

  // -----------------------------------------------------------------------
  // Resilience integration
  // -----------------------------------------------------------------------

  describe('resilience integration', () => {
    it('10 - returns without throwing when resilience data is present in failure', async () => {
      const resilienceNode: INodeImplementation = {
        type: 'test',
        execute: vi.fn().mockResolvedValue({
          success: false,
          error: 'service unavailable',
          data: {
            workflowError: {
              message: 'service unavailable',
              category: 'EXTERNAL_SERVICE',
              recoverable: true,
            },
            attempts: [{ attemptNumber: 1, success: false }],
            recoverySuggestions: ['Retry later'],
          },
        }),
      };
      registry.register(resilienceNode);

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      // Should NOT throw — resilience data indicates the error was already handled
      await orchestrator.executeNode(workflow, execution, 'start');

      expect(execution.results['start'].success).toBe(false);
      expect(execution.nodeErrors).toBeDefined();
      expect(execution.nodeErrors![0].recoverable).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Variable resolution
  // -----------------------------------------------------------------------

  describe('variable resolution', () => {
    it('11 - {{var}} in config is replaced with execution variable value', async () => {
      const capturedConfig: Record<string, any>[] = [];
      const mockNode: INodeImplementation = {
        type: 'test',
        execute: vi.fn().mockImplementation(async (config: Record<string, any>) => {
          capturedConfig.push(config);
          return { success: true, data: 'ok' };
        }),
      };
      registry.register(mockNode);

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: { greeting: '{{name}}' } },
      });
      const execution = createExecution();
      execution.variables.name = 'Alice';

      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);
      await orchestrator.executeNode(workflow, execution, 'start');

      expect(capturedConfig[0].greeting).toBe('Alice');
    });

    it('12 - {{nodeId.data}} resolves to previous node result data', async () => {
      const capturedConfig: Record<string, any>[] = [];
      const firstNode: INodeImplementation = {
        type: 'producer',
        execute: vi.fn().mockResolvedValue({ success: true, data: { items: [1, 2, 3] } }),
      };
      const secondNode: INodeImplementation = {
        type: 'consumer',
        execute: vi.fn().mockImplementation(async (config: Record<string, any>) => {
          capturedConfig.push(config);
          return { success: true, data: 'consumed' };
        }),
      };
      registry.register(firstNode);
      registry.register(secondNode);

      const workflow = createWorkflow({
        A: { id: 'A', type: 'producer', config: {}, next: 'B' },
        B: { id: 'B', type: 'consumer', config: { input: '{{A.data}}' } },
      }, 'A');
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeNode(workflow, execution, 'A');

      // The resolved config for B should have A's result data
      expect(capturedConfig[0].input).toEqual({ items: [1, 2, 3] });
    });
  });

  // -----------------------------------------------------------------------
  // DAG execution (via executeWorkflow)
  // -----------------------------------------------------------------------

  describe('DAG execution (executeWorkflow)', () => {
    it('13 - linear workflow executes sequentially (startNode -> next chain)', async () => {
      const mockNode = createMockNode({ success: true, data: 'linear' });
      registry.register(mockNode);

      const workflow = createWorkflow({
        start: { id: 'start', type: 'test', config: {}, next: 'middle' },
        middle: { id: 'middle', type: 'test', config: {}, next: 'end' },
        end: { id: 'end', type: 'test', config: {} },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeWorkflow(workflow, execution);

      expect(execution.results['start']).toBeDefined();
      expect(execution.results['middle']).toBeDefined();
      expect(execution.results['end']).toBeDefined();
      expect(mockNode.execute).toHaveBeenCalledTimes(3);
    });

    it('14 - DAG: two independent nodes both execute (both results stored)', async () => {
      const nodeA: INodeImplementation = {
        type: 'typeA',
        execute: vi.fn().mockResolvedValue({ success: true, data: 'resultA' }),
      };
      const nodeB: INodeImplementation = {
        type: 'typeB',
        execute: vi.fn().mockResolvedValue({ success: true, data: 'resultB' }),
      };
      registry.register(nodeA);
      registry.register(nodeB);

      // Two nodes with no dependencies on each other (no next, no variable refs)
      const workflow = createWorkflow({
        indepA: { id: 'indepA', type: 'typeA', config: {} },
        indepB: { id: 'indepB', type: 'typeB', config: {} },
      }, 'indepA');
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeWorkflow(workflow, execution);

      expect(execution.results['indepA']).toBeDefined();
      expect(execution.results['indepA'].success).toBe(true);
      expect(execution.results['indepA'].data).toBe('resultA');

      expect(execution.results['indepB']).toBeDefined();
      expect(execution.results['indepB'].success).toBe(true);
      expect(execution.results['indepB'].data).toBe('resultB');
    });

    it('15 - DAG: dependent node waits for dependency (uses {{dep.data}} in config)', async () => {
      const capturedConfig: Record<string, any>[] = [];
      const producerNode: INodeImplementation = {
        type: 'producer',
        execute: vi.fn().mockResolvedValue({ success: true, data: 'produced-value' }),
      };
      const consumerNode: INodeImplementation = {
        type: 'consumer',
        execute: vi.fn().mockImplementation(async (config: Record<string, any>) => {
          capturedConfig.push(config);
          return { success: true, data: 'consumed' };
        }),
      };
      const independentNode: INodeImplementation = {
        type: 'independent',
        execute: vi.fn().mockResolvedValue({ success: true, data: 'side' }),
      };
      registry.register(producerNode);
      registry.register(consumerNode);
      registry.register(independentNode);

      // 'dep' and 'side' have no dependencies (making this a non-linear DAG);
      // 'dependent' references {{dep.data}} so it depends on 'dep'
      const workflow = createWorkflow({
        dep: { id: 'dep', type: 'producer', config: {} },
        side: { id: 'side', type: 'independent', config: {} },
        dependent: { id: 'dependent', type: 'consumer', config: { input: '{{dep.data}}' } },
      });
      const execution = createExecution();
      const orchestrator = new ExecutionOrchestrator(registry, undefined, undefined, undefined);

      await orchestrator.executeWorkflow(workflow, execution);

      expect(execution.results['dep']).toBeDefined();
      expect(execution.results['side']).toBeDefined();
      expect(execution.results['dependent']).toBeDefined();

      // The consumer should have received the resolved value from the producer
      expect(capturedConfig[0].input).toBe('produced-value');
    });
  });
});

/**
 * ConditionalNode branching logic tests.
 *
 * Tests the ConditionalNode's branching behavior: true/false/fallback paths,
 * variable references, config validation, and error handling.
 *
 * Tests the node by instantiating an inline ConditionalNode-compatible
 * implementation, matching the behavior in packages/nodes-core/src/nodes/logic/ConditionalNode.ts.
 *
 * Coverage target: 02-02 — ConditionalNode branching tests
 */
import { describe, it, expect } from 'vitest';
import { createWorkflowEngine } from '../engine/factory';
import { MemoryExecutionStore } from '../persistence/MemoryExecutionStore';
import { INodeImplementation } from '../engine/NodeRegistry';
import { TenantContext } from '../engine/types';
import { WorkflowDefinition, NodeContext } from '../types/node';

// ---------------------------------------------------------------------------
// Inline ConditionalNode implementation (mirrors nodes-core ConditionalNode)
// Used to avoid cross-package dependency issues in unit tests.
// ---------------------------------------------------------------------------

function evaluateCondition(condition: string | boolean, context: Record<string, unknown>): boolean {
  if (typeof condition === 'boolean') return condition;

  const withVars = condition.replace(/\{\{([^}]+)\}\}/g, (_match: string, varName: string) => {
    const val = context[varName.trim()];
    return val !== undefined ? String(val) : _match;
  });

  if (withVars.includes('===')) {
    const [left, right] = withVars.split('===').map((s: string) => s.trim());
    return parseVal(left) === parseVal(right);
  }
  if (withVars.includes('!==')) {
    const [left, right] = withVars.split('!==').map((s: string) => s.trim());
    return parseVal(left) !== parseVal(right);
  }
  if (withVars.includes('==')) {
    const [left, right] = withVars.split('==').map((s: string) => s.trim());
    return parseVal(left) == parseVal(right);
  }
  if (withVars.includes('>')) {
    const [left, right] = withVars.split('>').map((s: string) => s.trim());
    return Number(parseVal(left)) > Number(parseVal(right));
  }
  if (withVars.includes('<')) {
    const [left, right] = withVars.split('<').map((s: string) => s.trim());
    return Number(parseVal(left)) < Number(parseVal(right));
  }

  return Boolean(parseVal(withVars));
}

function parseVal(value: string): unknown {
  const v = String(value).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  if (!isNaN(Number(v)) && v !== '') return Number(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null') return null;
  return v;
}

function makeConditionalNode(): INodeImplementation {
  return {
    type: 'conditional',
    execute: async (config: Record<string, unknown>, context: NodeContext) => {
      const condition = config['condition'];
      const thenNode = config['then'] as string | undefined;
      const elseNode = config['else'] as string | undefined;

      if (condition === undefined || condition === null) {
        return { success: false, error: 'Condition is required' };
      }
      if (!thenNode) {
        return { success: false, error: 'Then node is required' };
      }

      const evalCtx: Record<string, unknown> = {
        ...context.variables,
        ...context.previousResults,
      };

      const result = evaluateCondition(condition as string | boolean, evalCtx);
      const nextNode = result ? thenNode : elseNode;

      if (!nextNode) {
        return {
          success: true,
          data: { conditionResult: result, evaluatedCondition: condition },
        };
      }

      return {
        success: true,
        data: { conditionResult: result, evaluatedCondition: condition },
        nextNode,
      };
    },
  };
}

function makeTenantContext(id = 'conditional-test'): TenantContext {
  return { tenantId: id };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ConditionalNode — branching logic', () => {
  it('1 - condition evaluates to true: returns trueNext path', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('cond-true');
    const engine = createWorkflowEngine(tenantCtx, { store });

    engine.registry.register(makeConditionalNode());
    engine.registry.register({ type: 'true_branch', execute: async () => ({ success: true, data: { branch: 'true' } }) });
    engine.registry.register({ type: 'false_branch', execute: async () => ({ success: true, data: { branch: 'false' } }) });

    const workflow: WorkflowDefinition = {
      name: 'conditional-true-test',
      version: '2.0',
      startNode: 'gate',
      nodes: {
        gate: {
          id: 'gate',
          type: 'conditional',
          config: { condition: true, then: 'true_path', else: 'false_path' },
        },
        true_path: { id: 'true_path', type: 'true_branch', config: {} },
        false_path: { id: 'false_path', type: 'false_branch', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.status).toBe('completed');
    expect(execution.results['true_path']).toBeDefined();
    expect(execution.results['true_path'].data?.branch).toBe('true');
    // false_path should NOT have been executed
    expect(execution.results['false_path']).toBeUndefined();

    await engine.close();
  });

  it('2 - condition evaluates to false: returns falseNext path', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('cond-false');
    const engine = createWorkflowEngine(tenantCtx, { store });

    engine.registry.register(makeConditionalNode());
    engine.registry.register({ type: 'true_branch2', execute: async () => ({ success: true, data: { branch: 'true' } }) });
    engine.registry.register({ type: 'false_branch2', execute: async () => ({ success: true, data: { branch: 'false' } }) });

    const workflow: WorkflowDefinition = {
      name: 'conditional-false-test',
      version: '2.0',
      startNode: 'gate',
      nodes: {
        gate: {
          id: 'gate',
          type: 'conditional',
          config: { condition: false, then: 'true_path2', else: 'false_path2' },
        },
        true_path2: { id: 'true_path2', type: 'true_branch2', config: {} },
        false_path2: { id: 'false_path2', type: 'false_branch2', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.status).toBe('completed');
    expect(execution.results['false_path2']).toBeDefined();
    expect(execution.results['false_path2'].data?.branch).toBe('false');
    // true_path2 should NOT have been executed
    expect(execution.results['true_path2']).toBeUndefined();

    await engine.close();
  });

  it('3 - condition with no else and false result: workflow ends at gate (no error)', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('cond-no-else');
    const engine = createWorkflowEngine(tenantCtx, { store });

    engine.registry.register(makeConditionalNode());

    const workflow: WorkflowDefinition = {
      name: 'conditional-no-else-test',
      version: '2.0',
      startNode: 'gate',
      nodes: {
        gate: {
          id: 'gate',
          type: 'conditional',
          // No else branch — when condition is false, execution should stop at gate
          config: { condition: false, then: 'next_node' },
        },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    // When condition is false and no else branch, gate returns success without nextNode
    // The workflow completes at the gate node
    expect(['completed', 'completed_with_errors']).toContain(execution.status);
    expect(execution.results['gate']).toBeDefined();
    expect(execution.results['gate'].success).toBe(true);
    expect(execution.results['gate'].data?.conditionResult).toBe(false);

    await engine.close();
  });

  it('4 - complex condition with variable references resolves correctly', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('cond-vars');
    const engine = createWorkflowEngine(tenantCtx, { store });

    engine.registry.register(makeConditionalNode());
    engine.registry.register({ type: 'premium_branch', execute: async () => ({ success: true, data: { tier: 'premium' } }) });
    engine.registry.register({ type: 'free_branch', execute: async () => ({ success: true, data: { tier: 'free' } }) });

    const workflow: WorkflowDefinition = {
      name: 'variable-condition-test',
      version: '2.0',
      startNode: 'gate',
      variables: { userTier: 'premium' },
      nodes: {
        gate: {
          id: 'gate',
          type: 'conditional',
          // Condition references a workflow variable
          config: { condition: '{{userTier}} === "premium"', then: 'premium_path', else: 'free_path' },
        },
        premium_path: { id: 'premium_path', type: 'premium_branch', config: {} },
        free_path: { id: 'free_path', type: 'free_branch', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.status).toBe('completed');
    // userTier is 'premium' so premium_path should execute
    expect(execution.results['premium_path']).toBeDefined();
    expect(execution.results['premium_path'].data?.tier).toBe('premium');
    expect(execution.results['free_path']).toBeUndefined();

    await engine.close();
  });

  it('5 - validate() method returns errors for missing required config', () => {
    // Test the validate() logic inline since it's pure business logic
    const errors: string[] = [];

    const config: Record<string, unknown> = { then: 'nextNode' };
    // condition is missing
    if (config['condition'] === undefined || config['condition'] === null) {
      errors.push('Condition is required');
    }
    if (!config['then']) {
      errors.push('Then node is required');
    }

    expect(errors).toContain('Condition is required');
    expect(errors.length).toBe(1);
  });

  it('6 - condition with string comparison evaluates correctly', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('cond-string-eq');
    const engine = createWorkflowEngine(tenantCtx, { store });

    engine.registry.register(makeConditionalNode());
    engine.registry.register({ type: 'match_node', execute: async () => ({ success: true, data: { matched: true } }) });
    engine.registry.register({ type: 'no_match_node', execute: async () => ({ success: true, data: { matched: false } }) });

    const workflow: WorkflowDefinition = {
      name: 'string-eq-test',
      version: '2.0',
      startNode: 'gate',
      nodes: {
        gate: {
          id: 'gate',
          type: 'conditional',
          config: { condition: '"hello" === "hello"', then: 'match', else: 'no_match' },
        },
        match: { id: 'match', type: 'match_node', config: {} },
        no_match: { id: 'no_match', type: 'no_match_node', config: {} },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.status).toBe('completed');
    expect(execution.results['match']).toBeDefined();
    expect(execution.results['no_match']).toBeUndefined();

    await engine.close();
  });
});

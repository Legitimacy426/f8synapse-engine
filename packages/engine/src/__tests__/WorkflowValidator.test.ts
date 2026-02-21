import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WorkflowValidator, ValidationResult } from '../engine/WorkflowValidator';
import { NodeRegistry } from '../engine/NodeRegistry';
import { WorkflowDefinition } from '../types/node';

// Silence logger output during tests
vi.mock('../utils/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// Helper to build a minimal valid WorkflowDefinition
function makeWorkflow(overrides: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    id: 'test-workflow',
    name: 'Test Workflow',
    version: '1.0.0',
    startNode: 'nodeA',
    nodes: {
      nodeA: { type: 'http', config: {} },
    },
    ...overrides,
  } as WorkflowDefinition;
}

// Helper to create a NodeRegistry with http type registered
function makeRegistry(): NodeRegistry {
  const registry = new NodeRegistry();
  // Register a minimal node type so validateNodes doesn't reject our test nodes
  registry.register('http', {
    type: 'http',
    execute: async () => ({ success: true, output: {} }),
  } as any);
  return registry;
}

describe('WorkflowValidator.validateCircularDependencies', () => {
  let validator: WorkflowValidator;

  beforeEach(() => {
    validator = new WorkflowValidator(makeRegistry());
  });

  it('Test 1: Linear workflow (A -> B -> C) returns empty cycles array', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeB' } as any,
        nodeB: { type: 'http', config: {}, next: 'nodeC' } as any,
        nodeC: { type: 'http', config: {} } as any,
      },
    });
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles).toEqual([]);
  });

  it('Test 2: Simple cycle (A -> B -> A via next) returns cycle containing [A, B, A]', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeB' } as any,
        nodeB: { type: 'http', config: {}, next: 'nodeA' } as any,
      },
    });
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles.length).toBeGreaterThan(0);
    // The cycle should contain both nodeA and nodeB
    const allNodes = cycles.flat();
    expect(allNodes).toContain('nodeA');
    expect(allNodes).toContain('nodeB');
  });

  it('Test 3: Self-reference (A.next = A) returns cycle [A, A]', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeA' } as any,
      },
    });
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles.length).toBeGreaterThan(0);
    expect(cycles[0]).toContain('nodeA');
  });

  it('Test 4: Diamond shape (A -> B, A -> C, B -> D, C -> D) is NOT a cycle', () => {
    const workflow = makeWorkflow({
      startNode: 'nodeA',
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeB', onError: 'nodeC' } as any,
        nodeB: { type: 'http', config: {}, next: 'nodeD' } as any,
        nodeC: { type: 'http', config: {}, next: 'nodeD' } as any,
        nodeD: { type: 'http', config: {} } as any,
      },
    });
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles).toEqual([]);
  });

  it('Test 5: Variable reference cycle — nodeA config has {{nodeB.data}}, nodeB config has {{nodeA.data}} — detected as cycle', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: { url: '{{nodeB.data}}' } } as any,
        nodeB: { type: 'http', config: { url: '{{nodeA.data}}' } } as any,
      },
    });
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles.length).toBeGreaterThan(0);
    const allNodes = cycles.flat();
    expect(allNodes).toContain('nodeA');
    expect(allNodes).toContain('nodeB');
  });

  it('Test 6: Long chain with cycle at the end (A -> B -> C -> D -> B) detected', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeB' } as any,
        nodeB: { type: 'http', config: {}, next: 'nodeC' } as any,
        nodeC: { type: 'http', config: {}, next: 'nodeD' } as any,
        nodeD: { type: 'http', config: {}, next: 'nodeB' } as any,
      },
    });
    const cycles = validator.validateCircularDependencies(workflow);
    expect(cycles.length).toBeGreaterThan(0);
    const allNodes = cycles.flat();
    expect(allNodes).toContain('nodeB');
  });
});

describe('WorkflowValidator.validateVariableFlow', () => {
  let validator: WorkflowValidator;

  beforeEach(() => {
    validator = new WorkflowValidator(makeRegistry());
  });

  it('Test 7: Workflow with {{nonExistentNode.data}} in config returns valid=false with error', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: { url: '{{ghostNode.data}}' } } as any,
      },
    });
    const result: ValidationResult = validator.validateVariableFlow(workflow);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.some(e => e.includes('ghostNode'))).toBe(true);
  });

  it('Test 8: Workflow with valid {{existingNode.data}} returns valid=true', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {} } as any,
        nodeB: { type: 'http', config: { url: '{{nodeA.data}}' } } as any,
      },
    });
    const result: ValidationResult = validator.validateVariableFlow(workflow);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('Test 9: Deeply nested config object with template reference is found and validated', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: {
          type: 'http',
          config: {
            level1: {
              level2: {
                value: '{{missingNode.output}}',
              },
            },
          },
        } as any,
      },
    });
    const result: ValidationResult = validator.validateVariableFlow(workflow);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes('missingNode'))).toBe(true);
  });
});

describe('WorkflowValidator.validateSecurityConstraints', () => {
  let validator: WorkflowValidator;

  beforeEach(() => {
    validator = new WorkflowValidator(makeRegistry());
  });

  it('Test 10: Node with URL config pointing to 169.254.169.254 returns valid=false', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: { url: 'http://169.254.169.254/latest/meta-data' } } as any,
      },
    });
    const result: ValidationResult = validator.validateSecurityConstraints(workflow);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('Test 11: Node with URL config pointing to 10.0.0.1 returns valid=false', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: { url: 'http://10.0.0.1/admin' } } as any,
      },
    });
    const result: ValidationResult = validator.validateSecurityConstraints(workflow);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('Test 12: Node with URL config pointing to https://api.example.com returns valid=true', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: { url: 'https://api.example.com/data' } } as any,
      },
    });
    const result: ValidationResult = validator.validateSecurityConstraints(workflow);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
});

describe('WorkflowValidator.validateWorkflow (integration)', () => {
  let validator: WorkflowValidator;

  beforeEach(() => {
    validator = new WorkflowValidator(makeRegistry());
  });

  it('Test 13: Cyclic workflow returns valid=false with error message containing "circular"', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeB' } as any,
        nodeB: { type: 'http', config: {}, next: 'nodeA' } as any,
      },
    });
    const result: ValidationResult = validator.validateWorkflow(workflow);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.toLowerCase().includes('circular'))).toBe(true);
  });

  it('Test 14: Acyclic workflow with no issues returns valid=true', () => {
    const workflow = makeWorkflow({
      nodes: {
        nodeA: { type: 'http', config: {}, next: 'nodeB' } as any,
        nodeB: { type: 'http', config: {} } as any,
      },
    });
    const result: ValidationResult = validator.validateWorkflow(workflow);
    expect(result.valid).toBe(true);
  });
});

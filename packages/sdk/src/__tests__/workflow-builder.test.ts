import { describe, it, expect } from 'vitest';
import { workflow, WorkflowBuilder } from '../builder/WorkflowBuilder';

describe('WorkflowBuilder', () => {
  // Test 1: Empty workflow builds with correct defaults
  it('workflow("my-flow").build() returns a valid WorkflowDefinitionV2 with defaults', () => {
    const result = workflow('my-flow').build();
    expect(result).toEqual({
      version: 2,
      name: 'my-flow',
      start: '',
      variables: {},
      nodes: {},
    });
  });

  // Test 2: Single node sets start and adds node correctly
  it('single .node() call sets start and node config correctly', () => {
    const result = workflow('test')
      .node('a', 'http_request', { url: 'https://example.com' })
      .build();

    expect(result.start).toBe('a');
    expect(result.nodes).toHaveProperty('a');
    expect(result.nodes['a'].type).toBe('http_request');
    expect(result.nodes['a'].config).toEqual({ url: 'https://example.com' });
  });

  // Test 3: Two nodes auto-chain via next field
  it('two sequential .node() calls auto-chain (a.next = b)', () => {
    const result = workflow()
      .node('a', 'http_request')
      .node('b', 'code')
      .build();

    expect(result.start).toBe('a');
    expect(result.nodes['a'].next).toBe('b');
    expect(result.nodes['b'].next).toBeUndefined();
  });

  // Test 4: Three nodes auto-chain in sequence
  it('three sequential .node() calls auto-chain (a→b→c)', () => {
    const result = workflow()
      .node('a', 'http_request')
      .node('b', 'code')
      .node('c', 'template')
      .build();

    expect(result.start).toBe('a');
    expect(result.nodes['a'].next).toBe('b');
    expect(result.nodes['b'].next).toBe('c');
    expect(result.nodes['c'].next).toBeUndefined();
  });

  // Test 5: .then() overrides auto-chain for branching
  it('.then(id) overrides default next for branching workflows', () => {
    const result = workflow()
      .node('a', 'conditional', { condition: 'x > 0' })
      .then('c') // a should go to c, not b
      .node('b', 'code')
      .node('c', 'template')
      .build();

    expect(result.start).toBe('a');
    expect(result.nodes['a'].next).toBe('c'); // explicitly set to 'c'
    expect(result.nodes['b'].next).toBe('c'); // b auto-chains to c
  });

  // Test 6: .variables() sets workflow-level variables
  it('.variables() sets workflow-level variables on the built definition', () => {
    const result = workflow()
      .variables({ prompt: 'hello' })
      .node('a', 'ai_completion')
      .build();

    expect(result.variables).toEqual({ prompt: 'hello' });
  });

  // Test 7: .name() sets the workflow name
  it('.name() sets the workflow name', () => {
    const result = workflow()
      .name('renamed')
      .node('a', 'code')
      .build();

    expect(result.name).toBe('renamed');
  });

  // Test 8: Built output always has version: 2
  it('built output always has version: 2', () => {
    const result1 = workflow('flow1').build();
    const result2 = workflow().node('a', 'code').build();

    expect(result1.version).toBe(2);
    expect(result2.version).toBe(2);
  });
});

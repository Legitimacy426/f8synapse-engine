import type { WorkflowDefinitionV2 } from '@f8synapse/engine';

/**
 * Internal representation of a node definition during building.
 */
interface NodeDef {
  id: string;
  type: string;
  config: Record<string, unknown>;
  next?: string;
}

/**
 * Fluent builder for constructing WorkflowDefinitionV2 objects without raw JSON.
 *
 * @example
 * ```typescript
 * const def = workflow('my-flow')
 *   .variables({ apiKey: 'abc' })
 *   .node('fetch', 'http_request', { url: 'https://api.example.com' })
 *   .node('process', 'code', { code: '...' })
 *   .build();
 * ```
 */
export class WorkflowBuilder {
  private _name = 'workflow';
  private _start = '';
  private _variables: Record<string, unknown> = {};
  private _nodes: Map<string, NodeDef> = new Map();
  private _lastNodeId: string | null = null;

  /**
   * Sets the workflow name.
   * @param n - The workflow name
   */
  name(n: string): this {
    this._name = n;
    return this;
  }

  /**
   * Sets workflow-level variables available to all nodes during execution.
   * @param v - Key-value map of variable names to their initial values
   */
  variables(v: Record<string, unknown>): this {
    this._variables = v;
    return this;
  }

  /**
   * Adds a node to the workflow. The first node added becomes the start node.
   * Sequential calls auto-chain nodes via the `next` field unless overridden by `.then()`.
   *
   * @param id - Unique node identifier
   * @param type - Node type (e.g. 'http_request', 'code', 'ai_completion')
   * @param config - Node-specific configuration
   */
  node(id: string, type: string, config: Record<string, unknown> = {}): this {
    if (!this._start) this._start = id;
    if (this._lastNodeId && this._nodes.has(this._lastNodeId)) {
      const prev = this._nodes.get(this._lastNodeId)!;
      // Auto-chain only if next not already explicitly set via .then()
      if (!prev.next) prev.next = id;
    }
    this._nodes.set(id, { id, type, config });
    this._lastNodeId = id;
    return this;
  }

  /**
   * Overrides the default auto-chain next for the last added node.
   * Use this for branching workflows where the next node is not the immediately following one.
   *
   * @param nextId - The ID of the node that should follow the last added node
   */
  then(nextId: string): this {
    if (this._lastNodeId && this._nodes.has(this._lastNodeId)) {
      this._nodes.get(this._lastNodeId)!.next = nextId;
    }
    return this;
  }

  /**
   * Constructs and returns the WorkflowDefinitionV2 from the builder state.
   * The returned object is a plain data structure suitable for engine execution.
   */
  build(): WorkflowDefinitionV2 {
    const nodes: Record<string, { id: string; type: string; config: Record<string, unknown>; next?: string }> = {};
    for (const [id, def] of this._nodes) {
      nodes[id] = { id: def.id, type: def.type, config: def.config };
      if (def.next) nodes[id].next = def.next;
    }
    return {
      version: 2,
      name: this._name,
      start: this._start,
      variables: this._variables,
      nodes,
    } as WorkflowDefinitionV2;
  }
}

/**
 * Factory function for creating a WorkflowBuilder instance.
 * Entry point for the fluent builder API.
 *
 * @param name - Optional workflow name (defaults to 'workflow')
 *
 * @example
 * ```typescript
 * const def = workflow('my-flow')
 *   .node('a', 'http_request', { url: 'https://example.com' })
 *   .node('b', 'code', { code: 'return inputs' })
 *   .build();
 * ```
 */
export function workflow(name?: string): WorkflowBuilder {
  const b = new WorkflowBuilder();
  return name ? b.name(name) : b;
}

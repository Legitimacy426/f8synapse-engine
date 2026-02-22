import type { NodeRegistry, INodeImplementation } from '@f8synapse/engine';
import { A2AAgentNode } from './A2AAgentNode';

export { StorageManagerTaskStore } from './StorageManagerTaskStore';
export { WorkflowAgentExecutor } from './WorkflowAgentExecutor';
export { signAgentCard, verifyAgentCard } from './AgentCardSigner';
export { startA2AServer } from './A2AServer';
export type { A2AServerOptions } from './A2AServer';
export { A2AAgentNode } from './A2AAgentNode';
export type { A2AAgentNodeConfig } from './A2AAgentNode';
export { A2AClientManager } from './A2AClientManager';

const a2aNodeFactories = new Map<string, () => INodeImplementation>([
  ['a2a_agent', () => new A2AAgentNode()],
]);

/**
 * Registers all A2A node types into an existing registry.
 *
 * @example
 * ```typescript
 * import { createWorkflowEngine } from '@f8synapse/engine';
 * import { registerA2ANodes, A2AClientManager } from '@f8synapse/nodes-a2a';
 *
 * const engine = createWorkflowEngine({ ... });
 * registerA2ANodes(engine.nodeRegistry);
 * ```
 */
export function registerA2ANodes(registry: NodeRegistry): NodeRegistry {
  a2aNodeFactories.forEach((factory, type) => registry.registerByType(type, factory()));
  return registry;
}

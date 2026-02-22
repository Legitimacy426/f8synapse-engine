import type { NodeRegistry, INodeImplementation } from '@f8synapse/engine';
import { McpToolNode } from './McpToolNode';

export { McpClientManager } from './McpClientManager';
export type { ServerParams } from './McpClientManager';
export { McpToolNode } from './McpToolNode';
export type { McpToolConfig } from './McpToolNode';
export { startMcpServer } from './McpServerAdapter';
export type { McpServerOptions } from './McpServerAdapter';

const mcpNodeFactories = new Map<string, () => INodeImplementation>([
  ['mcp_tool', () => new McpToolNode()],
]);

/**
 * Registers all MCP node types into an existing registry.
 *
 * @example
 * ```typescript
 * import { createWorkflowEngine } from '@f8synapse/engine';
 * import { registerMcpNodes, McpClientManager } from '@f8synapse/nodes-mcp';
 *
 * const engine = createWorkflowEngine({ ... });
 * registerMcpNodes(engine.nodeRegistry);
 * ```
 */
export function registerMcpNodes(registry: NodeRegistry): NodeRegistry {
  mcpNodeFactories.forEach((factory, type) => registry.registerByType(type, factory()));
  return registry;
}

import type { NodeRegistry } from '@f8synapse/engine';

export { McpClientManager } from './McpClientManager';
export type { ServerParams } from './McpClientManager';

/**
 * Registers all MCP node types into an existing registry.
 * Currently a placeholder — McpToolNode will be registered in plan 03-02.
 */
export function registerMcpNodes(registry: NodeRegistry): NodeRegistry {
  // McpToolNode registration added in plan 03-02
  return registry;
}

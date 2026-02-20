import { logger } from '../utils/logger';
import { NodeContext, NodeResult } from '../types/node';
import { TenantContext } from './types';

/**
 * Node interface for runtime execution
 */
export interface INodeImplementation {
  type: string;
  execute: (config: Record<string, any>, context: NodeContext, tenantContext?: TenantContext) => Promise<NodeResult>;
  validate?: (config: any) => { valid: boolean; errors: string[] };
}

/**
 * NodeRegistry - Service-agnostic node management with plugin discovery
 * 
 * Core component responsible for managing node types and their implementations.
 * Designed for AI-native workflows with composable, swappable node implementations.
 * 
 * Key principles from VISION.md:
 * - Service Agnostic: No vendor lock-in, swappable implementations
 * - Composability: Universal primitives that combine infinitely
 * - AI-Native: Optimized for AI-generated workflows
 * 
 * @example
 * ```typescript
 * const registry = new NodeRegistry();
 * registry.register('custom_node', customNodeImplementation);
 * const nodeImpl = registry.get('custom_node');
 * ```
 */
export class NodeRegistry {
  private nodes = new Map<string, INodeImplementation>();

  /**
   * Registers a node implementation with the registry
   * 
   * @param node - Node implementation to register
   * @throws Error if node type already exists
   */
  register(node: INodeImplementation): void {
    if (this.nodes.has(node.type)) {
      logger.warn(`Overwriting existing node type: ${node.type}`);
    }
    
    this.nodes.set(node.type, node);
    logger.debug(`Registered node type: ${node.type}`);
  }

  /**
   * Registers a node implementation by type and implementation
   * 
   * @param type - Node type identifier
   * @param implementation - Node implementation
   */
  registerByType(type: string, implementation: INodeImplementation): void {
    if (this.nodes.has(type)) {
      logger.warn(`Overwriting existing node type: ${type}`);
    }
    
    this.nodes.set(type, implementation);
    logger.debug(`Registered node type: ${type}`);
  }

  /**
   * Unregisters a node type from the registry
   * 
   * @param type - Node type to unregister
   * @returns true if node was unregistered, false if not found
   */
  unregister(type: string): boolean {
    const result = this.nodes.delete(type);
    if (result) {
      logger.debug(`Unregistered node type: ${type}`);
    }
    return result;
  }

  /**
   * Retrieves a node implementation by type
   * 
   * @param type - Node type to retrieve
   * @returns Node implementation or undefined if not found
   */
  get(type: string): INodeImplementation | undefined {
    return this.nodes.get(type);
  }

  /**
   * Checks if a node type is registered
   * 
   * @param type - Node type to check
   * @returns true if registered, false otherwise
   */
  has(type: string): boolean {
    return this.nodes.has(type);
  }

  /**
   * Returns all registered node types
   * 
   * @returns Array of registered node type strings
   */
  list(): string[] {
    return Array.from(this.nodes.keys());
  }

  /**
   * Returns the number of registered nodes
   * 
   * @returns Number of registered nodes
   */
  size(): number {
    return this.nodes.size;
  }

  /**
   * Clears all registered nodes
   * Used primarily for testing and cleanup
   */
  clear(): void {
    const count = this.nodes.size;
    this.nodes.clear();
    logger.debug(`Cleared ${count} registered nodes`);
  }

  /**
   * Loads core nodes from their standard implementations
   * This method maintains backward compatibility with the original static imports
   * 
   * @param coreNodes - Map of core node implementations to register
   */
  async loadCoreNodes(coreNodes: Map<string, INodeImplementation>): Promise<void> {
    for (const [type, implementation] of coreNodes.entries()) {
      this.registerByType(type, implementation);
    }
    
    logger.info(`Loaded ${coreNodes.size} core nodes into registry`);
  }

  /**
   * Future: Plugin discovery mechanism for external node packages
   * This will enable dynamic loading of third-party nodes for AI-assisted workflows
   * 
   * @param pluginPath - Path to scan for plugin node implementations
   * @returns Promise resolving to number of loaded plugins
   * @alpha This is a placeholder for Stage 2 AI-assisted planning features
   */
  async loadFromDirectory(pluginPath: string): Promise<number> {
    // Placeholder for future plugin discovery implementation
    // Will enable AI to dynamically discover and load new node types
    logger.info(`Plugin discovery from ${pluginPath} - Not yet implemented (Stage 2 feature)`);
    return 0;
  }

  /**
   * Future: Validates that all required node types for AI workflows are available
   * This will be crucial for AI-generated workflow validation
   * 
   * @param requiredTypes - Array of node types required for a workflow
   * @returns Validation result indicating missing node types
   * @alpha This is a placeholder for Stage 2 AI-assisted planning features
   */
  validateRequiredTypes(requiredTypes: string[]): { valid: boolean; missing: string[] } {
    const missing = requiredTypes.filter(type => !this.has(type));
    
    return {
      valid: missing.length === 0,
      missing
    };
  }
}

import { UUID } from './common';
import { ResilienceConfig } from './resilience';
import { TenantContext } from '../engine/types';

// Base node execution context
export interface NodeContext {
  workflowId: UUID;
  executionId: UUID;
  variables: Record<string, any>;
  previousResults: Record<string, any>;
}

// Node execution result
export interface NodeResult {
  success: boolean;
  data?: any;
  error?: string;
  nextNode?: string;
  next?: string; // For branching nodes
  metadata?: Record<string, any>; // For extra info like parallel branches
}

// Base node interface - all nodes must implement this
export interface BaseNode {
  type: string;
  execute(config: Record<string, any>, context: NodeContext, tenantContext?: TenantContext): Promise<NodeResult>;
  validate?(config: Record<string, any>): { valid: boolean; errors: string[] };
}

/**
 * Extensible config map — consumers can use declaration merging to add
 * strongly-typed config shapes for specific node types.
 *
 * @example
 * ```typescript
 * declare module '@f8synapse/engine' {
 *   interface NodeConfigMap {
 *     code: { code: string; timeout?: number; memoryLimitMb?: number };
 *   }
 * }
 * ```
 */
export interface NodeConfigMap {
  [nodeType: string]: Record<string, any>;
}

// Node configuration in JSON workflows
export interface NodeDefinition<T extends string = string> {
  id: string;
  type: T;
  config: T extends keyof NodeConfigMap ? NodeConfigMap[T] : Record<string, any>;
  next?: string;
  onError?: string;
  description?: string;
  resilience?: ResilienceConfig;
}

export interface WorkflowInputDefinition {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  required?: boolean;
  description?: string;
  default?: any;
}

// Workflow definition structure
export interface WorkflowDefinition {
  name: string;
  version: string;
  description?: string;
  nodes: Record<string, NodeDefinition>;
  startNode: string;
  inputs?: Record<string, WorkflowInputDefinition>;
  variables?: Record<string, any>;
}

// Node error information for tracking failures
export interface NodeError {
  nodeId: string;
  nodeType: string;
  error: string;
  category?: string;
  timestamp: number;
  recoverable?: boolean;
  recoverySuggestions?: string[];
}

// Workflow execution tracking
export interface WorkflowExecution {
  id: UUID;
  workflowId: UUID;
  status: 'running' | 'completed' | 'completed_with_errors' | 'failed' | 'paused';
  startedAt: number;
  completedAt?: number;
  currentNode?: string;
  results: Record<string, any>;
  variables: Record<string, any>;
  error?: string;
  /** Array of node-level errors encountered during execution */
  nodeErrors?: NodeError[];
  /** Warning messages (non-fatal issues) */
  warnings?: string[];
}

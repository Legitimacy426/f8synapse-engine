import { NodeDefinition } from './node';

export interface WorkflowDefinitionV2 {
    version: 2;
    start: string;
    variables: Record<string, unknown>;
    nodes: Record<string, NodeDefinition>;
    metadata?: Record<string, unknown>;
    name?: string; // Optional in schema, but likely needed for internal use
}

/**
 * The only supported workflow definition format.
 * V1 workflows (array-based nodes, no start field) are no longer supported.
 * Use the V1MigrationError utility to provide clear upgrade guidance.
 */
export type WorkflowDefinitionInput = WorkflowDefinitionV2;

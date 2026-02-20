import { NodeDefinition } from './node';

export interface WorkflowDefinitionV2 {
    version: 2;
    start: string;
    variables: Record<string, any>;
    nodes: Record<string, NodeDefinition>;
    metadata?: any;
    name?: string; // Optional in schema, but likely needed for internal use
}

export interface WorkflowDefinitionV1 {
    version?: 1;
    nodes: Array<NodeDefinition>;
    variables: Record<string, any>;
    metadata?: any;
    name?: string;
}

export type WorkflowDefinitionInput = WorkflowDefinitionV1 | WorkflowDefinitionV2;

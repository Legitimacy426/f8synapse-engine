import { BaseNode, NodeResult } from '@f8synapse/engine';

export interface SetNodeConfig {
    variables: Record<string, any>;
}

export class SetNode implements BaseNode {
    type = 'set';

    async execute(config: Record<string, any>): Promise<NodeResult> {
        const { variables } = config as SetNodeConfig;
        return {
            success: true,
            data: variables
        };
    }
}

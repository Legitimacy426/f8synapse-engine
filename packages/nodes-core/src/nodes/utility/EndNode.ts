import { BaseNode, NodeResult } from '@f8synapse/engine';

export interface EndNodeConfig {
    success?: boolean;
    output?: any;
}

export class EndNode implements BaseNode {
    type = 'end';

    async execute(config: Record<string, any>): Promise<NodeResult> {
        const typedConfig = config as EndNodeConfig;
        return {
            success: typedConfig.success ?? true,
            data: typedConfig.output
        };
    }
}

import { BaseNode, NodeResult, NodeContext } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface LogNodeConfig {
    level?: 'info' | 'warn' | 'error' | 'debug';
    message: string;
    data?: any;
}

export class LogNode implements BaseNode {
    type = 'log';

    async execute(config: Record<string, any>, context: NodeContext, tenantContext?: TenantContext): Promise<NodeResult> {
        const typedConfig = config as LogNodeConfig;
        const level = typedConfig.level || 'info';

        logger[level](typedConfig.message, {
            tenantId: tenantContext?.tenantId,
            executionId: context.executionId,
            data: typedConfig.data
        });

        return { success: true };
    }
}

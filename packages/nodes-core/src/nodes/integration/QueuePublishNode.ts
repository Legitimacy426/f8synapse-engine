import { BaseNode, NodeResult, NodeContext } from '@f8synapse/engine';
import Redis from 'ioredis';
import { logger } from '@f8synapse/engine';

export interface QueuePublishConfig {
    queue: string;
    message: any;
    connectionString?: string;
}

export class QueuePublishNode implements BaseNode {
    type = 'queue_publish';

    async execute(config: Record<string, any>, _context: NodeContext): Promise<NodeResult> {
        const typedConfig = config as QueuePublishConfig;
        const connectionString = typedConfig.connectionString || process.env.REDIS_URL || 'redis://localhost:6379';

        const redis = new Redis(connectionString);

        try {
            // Use RPUSH for work queue pattern (compatible with BLPOP in ConsumeNode)
            await redis.rpush(typedConfig.queue, JSON.stringify(typedConfig.message));
            logger.info(`Pushed message to queue: ${typedConfig.queue}`);

            return { success: true };
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logger.error(`Failed to publish to queue: ${typedConfig.queue}`, { error: errorMessage });
            return { success: false, error: errorMessage };
        } finally {
            redis.disconnect();
        }
    }
}

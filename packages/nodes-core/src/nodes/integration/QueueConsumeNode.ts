import { BaseNode, NodeResult, NodeContext } from '@f8synapse/engine';
import Redis from 'ioredis';
import { logger } from '@f8synapse/engine';

export interface QueueConsumeConfig {
    queue: string;
    timeout?: number; // seconds to wait
    connectionString?: string;
}

export class QueueConsumeNode implements BaseNode {
    type = 'queue_consume';

    async execute(config: Record<string, any>, context: NodeContext): Promise<NodeResult> {
        const typedConfig = config as QueueConsumeConfig;
        const connectionString = typedConfig.connectionString || process.env.REDIS_URL || 'redis://localhost:6379';
        const timeout = typedConfig.timeout || 5; // default 5s wait

        const redis = new Redis(connectionString);

        try {
            // Use BLPOP for blocking list pop (queue pattern)
            // Note: 'publish' node used pub/sub, but 'consume' usually implies a job queue (list).
            // If we want pub/sub, we need subscribe, but that's async and long-running.
            // For workflow nodes, usually we want to pick up a job from a queue.
            // Let's assume we are using Redis Lists for queues here as it fits "consume" better than pub/sub.

            // If the publish node used 'publish' (Pub/Sub), this consume node won't see it unless it was already listening.
            // A better pattern for workflows is RPUSH (produce) and BLPOP (consume).
            // I will update QueuePublishNode to use RPUSH if we want persistence, or we stick to Pub/Sub if it's event triggering.
            // Given "Queue", List is more appropriate.

            // Let's assume List for now.

            const result = await redis.blpop(typedConfig.queue, timeout);

            if (result) {
                const [queueName, message] = result;
                let parsedMessage = message;
                try {
                    parsedMessage = JSON.parse(message);
                } catch (e) {
                    // keep as string
                }

                return {
                    success: true,
                    data: { message: parsedMessage }
                };
            } else {
                return {
                    success: true,
                    data: { message: null, timeout: true }
                };
            }

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logger.error(`Failed to consume from queue: ${typedConfig.queue}`, { error: errorMessage });
            return { success: false, error: errorMessage };
        } finally {
            redis.disconnect();
        }
    }
}

import { BaseNode, NodeContext, NodeResult, TenantContext, logger } from '@f8synapse/engine';
import { Pinecone } from '@pinecone-database/pinecone';
import OpenAI from 'openai';
import * as z from 'zod';

// Zod Schema for validation
const VectorSearchConfigSchema = z.object({
    collection: z.string().min(1, 'Collection/index name is required'),
    query: z.string().min(1, 'Query text is required'),
    topK: z.number().positive().optional(),
    namespace: z.string().optional(),
    filter: z.record(z.string(), z.any()).optional(),
    includeMetadata: z.boolean().optional(),
    includeValues: z.boolean().optional(),
    embeddingModel: z.string().optional(),
});

type VectorSearchConfig = z.infer<typeof VectorSearchConfigSchema>;

/**
 * VectorSearchNode - Search embeddings from Pinecone vector database
 *
 * Features:
 * - Automatic embedding generation using OpenAI
 * - Pinecone vector search with metadata
 * - Support for namespaces and filtering
 * - Connection caching for performance
 * - Perfect for RAG (Retrieval-Augmented Generation) workflows
 */
export class VectorSearchNode implements BaseNode {
    type = 'vector_search';

    // Cache Pinecone clients per tenant
    private static pineconeClients = new Map<string, Pinecone>();
    private static openaiClients = new Map<string, OpenAI>();

    async execute(
        config: Record<string, any>,
        context: NodeContext,
        tenantContext?: TenantContext
    ): Promise<NodeResult> {
        // 1. Validate Configuration
        const validation = VectorSearchConfigSchema.safeParse(config);
        if (!validation.success) {
            return {
                success: false,
                error: `Invalid configuration: ${validation.error.message}`,
            };
        }
        const safeConfig = validation.data;

        try {
            if (!tenantContext) {
                throw new Error('Tenant context is required for vector search operations');
            }

            logger.info(`Executing vector search in collection: ${safeConfig.collection}`, {
                tenantId: tenantContext.tenantId,
                topK: safeConfig.topK || 5,
            });

            // 2. Get API clients
            const { pinecone, openai } = await this.getClients(tenantContext);

            // 3. Generate embedding for query
            const embeddingModel = safeConfig.embeddingModel || 'text-embedding-3-small';
            const embeddingResponse = await openai.embeddings.create({
                model: embeddingModel,
                input: safeConfig.query,
            });

            const queryEmbedding = embeddingResponse.data[0].embedding;

            logger.info(`Generated embedding for query (dimension: ${queryEmbedding.length})`);

            // 4. Search Pinecone
            const index = pinecone.index(safeConfig.collection);

            const searchParams: any = {
                vector: queryEmbedding,
                topK: safeConfig.topK || 5,
                includeMetadata: safeConfig.includeMetadata ?? true,
                includeValues: safeConfig.includeValues ?? false,
            };

            // Add namespace if specified
            if (safeConfig.namespace) {
                searchParams.namespace = safeConfig.namespace;
            }

            // Add filter if specified
            if (safeConfig.filter) {
                searchParams.filter = safeConfig.filter;
            }

            const searchResults = await index.query(searchParams);

            logger.info(`Vector search completed: ${searchResults.matches.length} results found`);

            return {
                success: true,
                data: {
                    results: searchResults.matches.map(match => ({
                        id: match.id,
                        score: match.score,
                        metadata: match.metadata,
                        values: match.values,
                    })),
                    query: safeConfig.query,
                    topK: safeConfig.topK || 5,
                    collection: safeConfig.collection,
                    namespace: safeConfig.namespace,
                    executedAt: new Date().toISOString(),
                },
            };

        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logger.error(`Vector search failed: ${errorMessage}`, {
                tenantId: tenantContext?.tenantId,
                collection: safeConfig.collection,
            });

            return {
                success: false,
                error: errorMessage,
            };
        }
    }

    validate(config: Record<string, any>): { valid: boolean; errors: string[] } {
        const result = VectorSearchConfigSchema.safeParse(config);
        if (!result.success) {
            return {
                valid: false,
                errors: result.error.issues.map((e: z.ZodIssue) => `${e.path.join('.')}: ${e.message}`),
            };
        }

        return { valid: true, errors: [] };
    }

    /**
     * Get or create Pinecone and OpenAI clients for the tenant
     */
    private async getClients(tenantContext: TenantContext): Promise<{
        pinecone: Pinecone;
        openai: OpenAI;
    }> {
        const tenantId = tenantContext.tenantId;

        // Check cache first
        if (
            VectorSearchNode.pineconeClients.has(tenantId) &&
            VectorSearchNode.openaiClients.has(tenantId)
        ) {
            return {
                pinecone: VectorSearchNode.pineconeClients.get(tenantId)!,
                openai: VectorSearchNode.openaiClients.get(tenantId)!,
            };
        }

        // Get API keys from tenant secrets
        if (!tenantContext.secretsAdapter) {
            throw new Error('Secrets adapter is required to retrieve API keys');
        }

        const pineconeApiKey = await tenantContext.secretsAdapter.getSecret(
            tenantId,
            'PINECONE_API_KEY'
        );
        if (!pineconeApiKey) {
            throw new Error('PINECONE_API_KEY not found in tenant secrets');
        }

        const openaiApiKey = await tenantContext.secretsAdapter.getSecret(
            tenantId,
            'OPENAI_API_KEY'
        );
        if (!openaiApiKey) {
            throw new Error('OPENAI_API_KEY not found in tenant secrets');
        }

        // Create clients
        const pinecone = new Pinecone({
            apiKey: pineconeApiKey,
        });

        const openai = new OpenAI({
            apiKey: openaiApiKey,
        });

        // Cache clients
        VectorSearchNode.pineconeClients.set(tenantId, pinecone);
        VectorSearchNode.openaiClients.set(tenantId, openai);

        logger.info(`Created Pinecone and OpenAI clients for tenant: ${tenantId}`);

        return { pinecone, openai };
    }

    /**
     * Clear cached clients for a specific tenant
     */
    static clearClientCache(tenantId: string): void {
        VectorSearchNode.pineconeClients.delete(tenantId);
        VectorSearchNode.openaiClients.delete(tenantId);
        logger.info(`Cleared vector search client cache for tenant: ${tenantId}`);
    }

    /**
     * Clear all cached clients
     */
    static clearAllClientCaches(): void {
        VectorSearchNode.pineconeClients.clear();
        VectorSearchNode.openaiClients.clear();
        logger.info('Cleared all vector search client caches');
    }
}

const _default: VectorSearchNode = new VectorSearchNode();
export default _default;

import { BaseNode, NodeResult, NodeContext } from '@f8synapse/engine';

export interface ParallelNodeConfig {
    branches: string[]; // List of start node IDs for each parallel branch (required, at least 2)
    mode?: 'all' | 'race'; // Wait for all or first one (default: 'all')
    mergeStrategy?: 'merge' | 'array'; // How to combine branch results (default: 'merge')
}

export class ParallelNode implements BaseNode {
    type = 'parallel';

    validate(config: Record<string, any>): { valid: boolean; errors: string[] } {
        const errors: string[] = [];

        if (!config.branches || !Array.isArray(config.branches)) {
            errors.push("ParallelNode requires a 'branches' array");
        } else if (config.branches.length < 2) {
            errors.push("ParallelNode requires at least 2 branches");
        }

        if (config.mode && !['all', 'race'].includes(config.mode)) {
            errors.push("ParallelNode 'mode' must be 'all' or 'race'");
        }

        if (config.mergeStrategy && !['merge', 'array'].includes(config.mergeStrategy)) {
            errors.push("ParallelNode 'mergeStrategy' must be 'merge' or 'array'");
        }

        return { valid: errors.length === 0, errors };
    }

    async execute(config: Record<string, any>, _context: NodeContext): Promise<NodeResult> {
        const typedConfig = config as ParallelNodeConfig;
        const branches = typedConfig.branches || [];
        const mode = typedConfig.mode || 'all';
        const mergeStrategy = typedConfig.mergeStrategy || 'merge';

        // Return metadata that the orchestrator detects to trigger parallel branch execution.
        // The orchestrator reads metadata.parallel === true and spawns branches using the
        // immutable snapshot pattern (structuredClone per branch), then merges results.
        return {
            success: true,
            data: {
                branches,
                mode,
                mergeStrategy,
            },
            metadata: {
                parallel: true,
                branches,
                mode,
                mergeStrategy,
                synchronization: 'barrier', // all branches must complete before continuing
            }
        };
    }

    /**
     * Merges results from parallel branch executions into a single output.
     *
     * For mode 'all': waits for all branches and merges all results.
     * For mode 'race': uses the first completed branch result.
     *
     * @param branchResults - Map of branch node ID to its NodeResult
     * @param mergeStrategy - How to combine results: 'merge' (single object) or 'array' (array)
     * @returns Merged output record
     */
    mergeBranchResults(
        branchResults: Map<string, NodeResult>,
        mergeStrategy: 'merge' | 'array' = 'merge'
    ): Record<string, any> {
        const entries = Array.from(branchResults.entries());

        if (mergeStrategy === 'array') {
            return {
                results: entries.map(([branchId, result]) => ({
                    branchId,
                    success: result.success,
                    data: result.data,
                    error: result.error,
                })),
            };
        }

        // Default: 'merge' strategy — merge all branch data into a single object
        const merged: Record<string, any> = {};
        for (const [branchId, result] of entries) {
            if (result.success && result.data !== undefined) {
                // Prefix each branch's output with its branch ID to avoid key collisions
                merged[branchId] = result.data;
            }
        }

        return merged;
    }
}

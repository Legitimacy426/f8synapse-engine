import { BaseNode, NodeResult, NodeContext, WorkflowDefinition } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';

export interface SubworkflowNodeConfig {
    workflowId: string;
    inputs?: Record<string, any>;
    mode?: 'sync' | 'async';
}

export class SubworkflowNode implements BaseNode {
    type = 'subworkflow';

    async execute(config: Record<string, any>, context: NodeContext, tenantContext?: TenantContext): Promise<NodeResult> {
        const typedConfig = config as SubworkflowNodeConfig;
        const { workflowId, inputs, mode = 'sync' } = typedConfig;

        logger.debug('SubworkflowNode: Starting execution', {
            workflowId,
            mode,
            parentWorkflowId: context.workflowId,
            executionId: context.executionId
        });

        if (!tenantContext?.engine) {
            throw new Error('WorkflowEngine not available in TenantContext. Ensure the engine is properly initialized.');
        }

        if (!workflowId || typeof workflowId !== 'string' || workflowId.trim() === '') {
            throw new Error('SubworkflowNode requires a valid workflowId. Received: ' + JSON.stringify(workflowId));
        }

        // Normalize the workflowId (trim whitespace)
        const normalizedWorkflowId = workflowId.trim();

        // Recursion Detection
        // We track the chain of workflow definition IDs to prevent cycles
        const parentWorkflowIds = (context.variables?._parent_workflow_ids as string[]) || [];

        // Check if the target workflow is already in the call stack
        // We also check against the current context.workflowId because the immediate parent
        // might not be in the _parent_workflow_ids list yet if it's the root
        if (parentWorkflowIds.includes(normalizedWorkflowId) || context.workflowId === normalizedWorkflowId) {
            const callStack = [...parentWorkflowIds, context.workflowId].join(' -> ');
            throw new Error(`Recursion detected: Workflow "${normalizedWorkflowId}" is already in the call stack (${callStack}).`);
        }

        // Prepare inputs with updated recursion stack for the next level
        const nextParentWorkflowIds = [...parentWorkflowIds, context.workflowId];
        const workflowInputs = {
            ...(inputs || {}),
            _parent_workflow_ids: nextParentWorkflowIds
        };

        // 1. Fetch sub-workflow using the flexible lookup (supports ID, name, or internal id)
        logger.debug('SubworkflowNode: Looking up workflow', { identifier: normalizedWorkflowId });

        let workflowDef: WorkflowDefinition | undefined;
        try {
            workflowDef = await tenantContext.engine.getWorkflow(normalizedWorkflowId);
        } catch (lookupError) {
            logger.error('SubworkflowNode: Error during workflow lookup', {
                identifier: normalizedWorkflowId,
                error: lookupError instanceof Error ? lookupError.message : String(lookupError)
            });
            throw new Error(`Failed to look up subworkflow "${normalizedWorkflowId}": ${lookupError instanceof Error ? lookupError.message : String(lookupError)}`);
        }

        if (!workflowDef) {
            logger.warn('SubworkflowNode: Workflow not found', {
                identifier: normalizedWorkflowId,
                parentWorkflowId: context.workflowId
            });
            throw new Error(
                `Subworkflow not found: "${normalizedWorkflowId}". ` +
                `Please ensure the workflow exists and you're using the correct identifier. ` +
                `You can reference a workflow by its Convex ID, name, or internal id.`
            );
        }

        logger.info('SubworkflowNode: Workflow found, starting execution', {
            subworkflowName: workflowDef.name,
            subworkflowId: (workflowDef as any).id || (workflowDef as any)._convexId,
            mode
        });

        // 2. Execute sub-workflow
        const isAsync = mode === 'async';

        try {
            // Pass waitForCompletion: !isAsync to control whether we wait for the result
            const execution = await tenantContext.engine.executeWorkflow(
                workflowDef,
                workflowInputs,
                { waitForCompletion: !isAsync }
            );

            if (isAsync) {
                // For async mode, we return immediately with the execution ID
                logger.info('SubworkflowNode: Async execution started', {
                    executionId: execution.id,
                    subworkflowName: workflowDef.name
                });

                return {
                    success: true,
                    data: {
                        executionId: execution.id,
                        status: execution.status,
                        message: `Subworkflow "${workflowDef.name}" started in background`,
                        workflowName: workflowDef.name
                    }
                };
            }

            // For sync mode, we check the final status
            if (execution.status === 'failed' || execution.status === 'completed_with_errors') {
                logger.warn('SubworkflowNode: Execution completed with errors', {
                    executionId: execution.id,
                    status: execution.status,
                    error: execution.error,
                    subworkflowName: workflowDef.name
                });

                throw new Error(
                    `Subworkflow "${workflowDef.name}" ${execution.status === 'failed' ? 'failed' : 'completed with errors'}: ` +
                    `${execution.error || 'No error details available'}`
                );
            }

            logger.info('SubworkflowNode: Execution completed successfully', {
                executionId: execution.id,
                subworkflowName: workflowDef.name,
                resultCount: execution.results ? Object.keys(execution.results).length : 0
            });

            return {
                success: true,
                data: {
                    ...execution.results,
                    _subworkflow: {
                        executionId: execution.id,
                        workflowName: workflowDef.name,
                        status: execution.status
                    }
                }
            };
        } catch (execError) {
            // If it's already an Error we threw above, rethrow it
            if (execError instanceof Error && execError.message.includes('Subworkflow')) {
                throw execError;
            }

            logger.error('SubworkflowNode: Unexpected error during execution', {
                subworkflowName: workflowDef.name,
                error: execError instanceof Error ? execError.message : String(execError)
            });

            throw new Error(
                `Failed to execute subworkflow "${workflowDef.name}": ` +
                `${execError instanceof Error ? execError.message : String(execError)}`
            );
        }
    }
}

/**
 * Execution Analyzer Utility
 *
 * Provides utilities to analyze workflow execution results and extract
 * error information, statistics, and recovery suggestions.
 */

import { WorkflowExecution, NodeError } from '../types/node';

/**
 * Detailed error information extracted from execution
 */
export interface ExecutionErrorDetails {
  /** Total number of nodes that failed */
  failedNodesCount: number;
  /** List of failed node IDs */
  failedNodeIds: string[];
  /** Detailed node errors */
  nodeErrors: NodeError[];
  /** Whether any errors are recoverable */
  hasRecoverableErrors: boolean;
  /** Whether all errors are recoverable */
  allRecoverable: boolean;
  /** Aggregated recovery suggestions */
  recoverySuggestions: string[];
  /** Error categories found */
  errorCategories: string[];
  /** Human-readable summary */
  summary: string;
}

/**
 * Execution statistics
 */
export interface ExecutionStats {
  /** Total nodes in workflow */
  totalNodes: number;
  /** Successfully executed nodes */
  successfulNodes: number;
  /** Failed nodes */
  failedNodes: number;
  /** Execution duration in milliseconds */
  durationMs?: number;
  /** Success rate percentage */
  successRate: number;
}

/**
 * Analyzes execution results and extracts error details
 *
 * @param execution - The workflow execution to analyze
 * @returns Detailed error information
 */
export function analyzeExecutionErrors(execution: WorkflowExecution): ExecutionErrorDetails {
  const nodeErrors: NodeError[] = execution.nodeErrors || [];

  // Also check results for any failed nodes not tracked in nodeErrors
  const failedResults = Object.entries(execution.results)
    .filter(([_, result]) => result && result.success === false);

  // Create NodeError entries for results not already tracked
  for (const [nodeId, result] of failedResults) {
    if (!nodeErrors.some(ne => ne.nodeId === nodeId)) {
      nodeErrors.push({
        nodeId,
        nodeType: 'unknown',
        error: result.error || 'Unknown error',
        timestamp: result.executedAt || Date.now(),
        recoverable: false
      });
    }
  }

  const failedNodeIds = nodeErrors.map(ne => ne.nodeId);
  const errorCategories = [...new Set(nodeErrors.map(ne => ne.category).filter(Boolean))] as string[];
  const hasRecoverableErrors = nodeErrors.some(ne => ne.recoverable);
  const allRecoverable = nodeErrors.length > 0 && nodeErrors.every(ne => ne.recoverable);

  // Aggregate recovery suggestions
  const recoverySuggestions = [...new Set(
    nodeErrors.flatMap(ne => ne.recoverySuggestions || [])
  )];

  // Create summary
  let summary: string;
  if (nodeErrors.length === 0) {
    summary = 'No errors detected';
  } else if (nodeErrors.length === 1) {
    const err = nodeErrors[0];
    summary = `Node '${err.nodeId}' failed: ${err.error}`;
  } else {
    summary = `${nodeErrors.length} nodes failed: ${failedNodeIds.join(', ')}`;
  }

  return {
    failedNodesCount: nodeErrors.length,
    failedNodeIds,
    nodeErrors,
    hasRecoverableErrors,
    allRecoverable,
    recoverySuggestions,
    errorCategories,
    summary
  };
}

/**
 * Calculates execution statistics
 *
 * @param execution - The workflow execution to analyze
 * @returns Execution statistics
 */
export function getExecutionStats(execution: WorkflowExecution): ExecutionStats {
  const results = execution.results;
  const totalNodes = Object.keys(results).length;
  const successfulNodes = Object.values(results).filter(r => r && r.success === true).length;
  const failedNodes = totalNodes - successfulNodes;

  const durationMs = execution.completedAt
    ? execution.completedAt - execution.startedAt
    : undefined;

  const successRate = totalNodes > 0
    ? Math.round((successfulNodes / totalNodes) * 100)
    : 100;

  return {
    totalNodes,
    successfulNodes,
    failedNodes,
    durationMs,
    successRate
  };
}

/**
 * Checks if an execution has any errors
 *
 * @param execution - The workflow execution to check
 * @returns True if execution has errors
 */
export function hasExecutionErrors(execution: WorkflowExecution): boolean {
  // Check nodeErrors array
  if (execution.nodeErrors && execution.nodeErrors.length > 0) {
    return true;
  }

  // Check status
  if (execution.status === 'failed' || execution.status === 'completed_with_errors') {
    return true;
  }

  // Check results for failures
  return Object.values(execution.results).some(r => r && r.success === false);
}

/**
 * Gets a list of all node IDs that failed
 *
 * @param execution - The workflow execution to analyze
 * @returns Array of failed node IDs
 */
export function getFailedNodeIds(execution: WorkflowExecution): string[] {
  const failedIds = new Set<string>();

  // From nodeErrors
  if (execution.nodeErrors) {
    for (const err of execution.nodeErrors) {
      failedIds.add(err.nodeId);
    }
  }

  // From results
  for (const [nodeId, result] of Object.entries(execution.results)) {
    if (result && result.success === false) {
      failedIds.add(nodeId);
    }
  }

  return Array.from(failedIds);
}

/**
 * Creates a formatted error report for an execution
 *
 * @param execution - The workflow execution to report on
 * @returns Formatted error report string
 */
export function createErrorReport(execution: WorkflowExecution): string {
  const errors = analyzeExecutionErrors(execution);
  const stats = getExecutionStats(execution);

  const lines: string[] = [];

  lines.push('=== Workflow Execution Report ===');
  lines.push(`Execution ID: ${execution.id}`);
  lines.push(`Status: ${execution.status}`);
  lines.push(`Duration: ${stats.durationMs ? `${stats.durationMs}ms` : 'N/A'}`);
  lines.push('');
  lines.push('--- Statistics ---');
  lines.push(`Total Nodes: ${stats.totalNodes}`);
  lines.push(`Successful: ${stats.successfulNodes}`);
  lines.push(`Failed: ${stats.failedNodes}`);
  lines.push(`Success Rate: ${stats.successRate}%`);

  if (errors.failedNodesCount > 0) {
    lines.push('');
    lines.push('--- Errors ---');

    for (const nodeError of errors.nodeErrors) {
      lines.push(`• Node '${nodeError.nodeId}' (${nodeError.nodeType}):`);
      lines.push(`  Error: ${nodeError.error}`);
      if (nodeError.category) {
        lines.push(`  Category: ${nodeError.category}`);
      }
      if (nodeError.recoverable !== undefined) {
        lines.push(`  Recoverable: ${nodeError.recoverable ? 'Yes' : 'No'}`);
      }
    }

    if (errors.recoverySuggestions.length > 0) {
      lines.push('');
      lines.push('--- Recovery Suggestions ---');
      for (const suggestion of errors.recoverySuggestions) {
        lines.push(`• ${suggestion}`);
      }
    }
  }

  return lines.join('\n');
}

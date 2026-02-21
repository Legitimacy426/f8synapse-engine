/**
 * Example 06 — Parallel Execution
 *
 * Demonstrates running workflow branches concurrently using ParallelNode.
 * Three branches execute in parallel, then the workflow continues after all
 * branches complete (mode: 'all').
 *
 * ParallelNode config:
 *   branches: string[]   — start node IDs for each parallel branch
 *   mode: 'all' | 'race' — wait for all branches (default) or just the first
 *   mergeStrategy: 'merge' | 'array' — how branch results are combined
 *
 * The orchestrator runs branches using immutable per-branch state snapshots
 * (structuredClone), so branches cannot interfere with each other's variables.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/06-parallel-execution.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import { createWorkflowEngine, type WorkflowDefinition } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const tenantContext = { tenantId: 'parallel-execution-tenant' };

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

const workflow: WorkflowDefinition = {
  name: 'parallel-execution',
  version: '2.0',
  description: 'Runs three branches concurrently and merges their results',
  startNode: 'fanOut',
  nodes: {
    // ParallelNode fans out to multiple branches simultaneously
    fanOut: {
      id: 'fanOut',
      type: 'parallel',
      config: {
        branches: ['branch1Start', 'branch2Start', 'branch3Start'],
        mode: 'all',            // Wait for all branches to complete
        mergeStrategy: 'merge', // Merge branch outputs into a single object
      },
      next: 'summarize',
    },

    // Branch 1: compute a value
    branch1Start: {
      id: 'branch1Start',
      type: 'set',
      config: {
        variables: { branch1_result: 'Alpha processed', branch1_value: 42 },
      },
      next: 'branch1End',
    },
    branch1End: {
      id: 'branch1End',
      type: 'log',
      config: { level: 'info', message: 'Branch 1 complete' },
    },

    // Branch 2: produce a different value
    branch2Start: {
      id: 'branch2Start',
      type: 'set',
      config: {
        variables: { branch2_result: 'Beta processed', branch2_value: 99 },
      },
      next: 'branch2End',
    },
    branch2End: {
      id: 'branch2End',
      type: 'log',
      config: { level: 'info', message: 'Branch 2 complete' },
    },

    // Branch 3: produce a third value
    branch3Start: {
      id: 'branch3Start',
      type: 'set',
      config: {
        variables: { branch3_result: 'Gamma processed', branch3_value: 7 },
      },
      next: 'branch3End',
    },
    branch3End: {
      id: 'branch3End',
      type: 'log',
      config: { level: 'info', message: 'Branch 3 complete' },
    },

    // After all branches complete, this node runs with merged results available
    summarize: {
      id: 'summarize',
      type: 'log',
      config: {
        level: 'info',
        message: 'All parallel branches complete — results merged',
      },
      next: 'done',
    },

    done: {
      id: 'done',
      type: 'end',
      config: { success: true },
    },
  },
};

async function main() {
  const result = await engine.executeWorkflow(workflow, {});

  console.log('Execution status:', result.status);
  console.log('Nodes executed:', Object.keys(result.results).join(', '));
  console.log('\nParallel branch results (merged by node ID):');
  console.log('  fanOut result:', JSON.stringify(result.results['fanOut']?.data, null, 2));
  console.log('\nBranch 1 output:', result.results['branch1Start']?.data);
  console.log('Branch 2 output:', result.results['branch2Start']?.data);
  console.log('Branch 3 output:', result.results['branch3Start']?.data);

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

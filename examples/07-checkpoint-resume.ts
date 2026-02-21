/**
 * Example 07 — Checkpoint and Resume
 *
 * Demonstrates how to pause a long-running workflow at a checkpoint and
 * resume it from where it left off using a saved checkpoint ID.
 *
 * Checkpoint/resume lifecycle:
 *   1. Execute workflow with { enableCheckpoints: true }
 *   2. Get checkpoints via engine.getExecutionCheckpoints(executionId)
 *   3. Pick a checkpoint ID (e.g. the last one before the node you want to re-run)
 *   4. Resume using { resumeFromCheckpoint: checkpointId }
 *
 * The engine creates one checkpoint per node when enableCheckpoints is true.
 * Checkpoints capture variables, results, and current position so execution
 * can restart from any saved point.
 *
 * MemoryExecutionStore is used here via storage: { provider: 'memory' }.
 * For cross-process persistence, swap to a Convex or Redis store.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/07-checkpoint-resume.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import {
  createWorkflowEngine,
  type WorkflowDefinition,
  type UUID,
} from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const tenantContext = { tenantId: 'checkpoint-resume-tenant' };

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

const workflow: WorkflowDefinition = {
  name: 'checkpoint-resume',
  version: '2.0',
  description: 'Multi-step workflow that demonstrates checkpoint/resume',
  startNode: 'step1',
  nodes: {
    step1: {
      id: 'step1',
      type: 'set',
      config: { variables: { step1_done: true, progress: 'Step 1 complete' } },
      next: 'step2',
    },
    step2: {
      id: 'step2',
      type: 'log',
      config: { level: 'info', message: 'Executing step 2 of 3' },
      next: 'step3',
    },
    step3: {
      id: 'step3',
      type: 'set',
      config: { variables: { step3_done: true, progress: 'All steps complete' } },
      next: 'done',
    },
    done: {
      id: 'done',
      type: 'end',
      config: { success: true, output: { message: 'Workflow finished successfully' } },
    },
  },
};

async function main() {
  console.log('=== Phase 1: Initial execution with checkpoints enabled ===\n');

  // Execute with checkpoints — the engine saves state before each node
  const initialExecution = await engine.executeWorkflow(
    workflow,
    { inputVar: 'hello' },
    { enableCheckpoints: true }
  );

  console.log('Initial execution status:', initialExecution.status);
  console.log('Execution ID:', initialExecution.id);
  console.log('Nodes completed:', Object.keys(initialExecution.results).join(', '));

  // Retrieve the saved checkpoints for this execution
  const checkpoints = await engine.getExecutionCheckpoints(initialExecution.id as UUID);
  console.log(`\nSaved checkpoints: ${checkpoints.length}`);
  checkpoints.forEach((cp, i) => {
    console.log(`  [${i}] checkpoint ID: ${cp.id} | at node: ${cp.nodeId}`);
  });

  console.log('\n=== Phase 2: Resume from a specific checkpoint ===\n');

  if (checkpoints.length === 0) {
    console.log('No checkpoints saved — cannot demonstrate resume.');
    await engine.close();
    return;
  }

  // Resume from the first checkpoint (re-executes from step1 onwards)
  const firstCheckpoint = checkpoints[0];
  console.log(`Resuming from checkpoint: ${firstCheckpoint.id} (at node: ${firstCheckpoint.nodeId})`);

  const resumedExecution = await engine.executeWorkflow(
    workflow,
    {},
    { resumeFromCheckpoint: firstCheckpoint.id as UUID }
  );

  console.log('Resumed execution status:', resumedExecution.status);
  console.log('New execution ID:', resumedExecution.id);
  console.log('Nodes in resumed run:', Object.keys(resumedExecution.results).join(', '));
  console.log('resumed_from_checkpoint variable:', resumedExecution.variables['resumed_from_checkpoint']);

  console.log('\n=== Phase 3: Graceful error for missing checkpoint ===\n');

  const missingId = '00000000-0000-0000-0000-000000000000' as UUID;
  try {
    await engine.executeWorkflow(workflow, {}, { resumeFromCheckpoint: missingId });
    console.log('This line should not be reached');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log('Error (expected):', message);
  }

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

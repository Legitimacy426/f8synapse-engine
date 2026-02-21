/**
 * Example 01 — Hello World
 *
 * The simplest possible workflow: a single node that logs a greeting.
 * Copy-paste this file, run it, and you have a working F8 Synapse workflow.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/01-hello-world.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import { createWorkflowEngine, type WorkflowDefinition } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

// Create a tenant context — in production this is per-user/per-org
const tenantContext = { tenantId: 'hello-world-tenant' };

// Create the engine with all core nodes registered and in-memory storage
const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Define the workflow as a plain JSON object
const workflow: WorkflowDefinition = {
  name: 'hello-world',
  version: '2.0',
  description: 'Logs "Hello, F8 Synapse!" and exits',
  startNode: 'greet',
  nodes: {
    greet: {
      id: 'greet',
      type: 'log',
      config: {
        level: 'info',
        message: 'Hello, F8 Synapse!',
      },
      next: 'done',
    },
    done: {
      id: 'done',
      type: 'end',
      config: { success: true, output: { message: 'Workflow complete' } },
    },
  },
};

async function main() {
  // Execute the workflow
  const result = await engine.executeWorkflow(workflow, {});

  console.log('Execution status:', result.status);
  console.log('Final output:', result.results['done']?.data ?? result.results);

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

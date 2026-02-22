/**
 * Example 08 — Fluent Builder
 *
 * Builds and executes a workflow using the `workflow()` fluent API from `@f8synapse/sdk`.
 * No raw JSON needed — chain .node() calls and finish with .build().
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/08-fluent-builder.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import { workflow } from '@f8synapse/sdk';
import { createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

// Create a tenant context — in production this is per-user/per-org
const tenantContext = { tenantId: 'fluent-builder-tenant' };

// Create the engine with all core nodes registered and in-memory storage
const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Build a 3-node workflow using the fluent API:
//   init (set) → greet (log) → done (end)
//
// .node() calls auto-chain sequentially — no need to set `next` manually.
// .build() returns a WorkflowDefinitionV2 ready for engine.executeWorkflow().
const def = workflow('fluent-demo')
  .variables({ greeting: 'Hello from the fluent builder!' })
  .node('init', 'set', { variable: 'message', value: '{{variables.greeting}}' })
  .node('greet', 'log', { level: 'info', message: '{{variables.message}}' })
  .node('done', 'end', { success: true, output: { message: 'Fluent workflow complete' } })
  .build();

async function main() {
  console.log('Workflow definition:', JSON.stringify(def, null, 2));

  // Execute — the result is the same as with any WorkflowDefinitionV2
  const result = await engine.executeWorkflow(def, {});

  console.log('Execution status:', result.status);
  console.log('Final output:', result.results['done']?.data ?? result.results);

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

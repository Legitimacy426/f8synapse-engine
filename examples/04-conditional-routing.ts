/**
 * Example 04 — Conditional Routing
 *
 * Demonstrates branching workflow execution based on a variable value.
 * The ConditionalNode evaluates a condition string and routes to either
 * the `then` node (true) or the `else` node (false).
 *
 * Try changing `score` below to see the workflow route differently.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/04-conditional-routing.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import { createWorkflowEngine, type WorkflowDefinition } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const tenantContext = { tenantId: 'conditional-routing-tenant' };

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Input variables — change `score` to see the different branch execute
const inputs = {
  score: 85, // Try values above and below 70
};

const workflow: WorkflowDefinition = {
  name: 'conditional-routing',
  version: '2.0',
  description: 'Routes to "pass" or "fail" path based on a score variable',
  startNode: 'checkScore',
  variables: inputs,
  nodes: {
    // Evaluate the condition: score >= 70
    checkScore: {
      id: 'checkScore',
      type: 'conditional',
      config: {
        // ConditionalNode supports: ===, !==, >=, <=, >, <, &&, ||, contains
        // Variables are interpolated with {{variableName}} syntax
        condition: '{{score}} >= 70',
        then: 'passBranch',
        else: 'failBranch',
      },
      // No `next` here — ConditionalNode sets nextNode dynamically
    },

    // True branch: score is passing
    passBranch: {
      id: 'passBranch',
      type: 'log',
      config: {
        level: 'info',
        message: 'Score is passing — routing to success path',
      },
      next: 'setPassResult',
    },
    setPassResult: {
      id: 'setPassResult',
      type: 'set',
      config: {
        variables: { outcome: 'PASS', recommendation: 'Proceed to next stage' },
      },
      next: 'done',
    },

    // False branch: score is failing
    failBranch: {
      id: 'failBranch',
      type: 'log',
      config: {
        level: 'warn',
        message: 'Score is below threshold — routing to remediation path',
      },
      next: 'setFailResult',
    },
    setFailResult: {
      id: 'setFailResult',
      type: 'set',
      config: {
        variables: { outcome: 'FAIL', recommendation: 'Schedule remediation training' },
      },
      next: 'done',
    },

    // Common end node — both branches converge here
    done: {
      id: 'done',
      type: 'end',
      config: { success: true },
    },
  },
};

async function main() {
  const result = await engine.executeWorkflow(workflow, inputs);

  console.log('Execution status:', result.status);
  console.log('Condition result:', result.results['checkScore']?.data?.conditionResult);
  console.log('Outcome:', result.results['setPassResult']?.data?.outcome ?? result.results['setFailResult']?.data?.outcome);
  console.log('Recommendation:', result.results['setPassResult']?.data?.recommendation ?? result.results['setFailResult']?.data?.recommendation);
  console.log('\nFull execution path (nodes that ran):');
  console.log(Object.keys(result.results).join(' -> '));

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

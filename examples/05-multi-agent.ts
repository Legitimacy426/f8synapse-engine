/**
 * Example 05 — Multi-Agent Orchestration
 *
 * Demonstrates using AgentNode to run an AI agent that can call tools.
 * The agent uses a planning instruction and a tool to perform a calculation,
 * showing how agents can take actions in a sandboxed environment.
 *
 * SETUP:
 *   export OPENAI_API_KEY=sk-...
 *   npx tsx --tsconfig examples/tsconfig.json examples/05-multi-agent.ts
 *
 * SECURITY NOTE:
 *   Tool implementations run inside an `isolated-vm` sandbox. Access to Node.js
 *   globals (process, require, fs, eval) is blocked. The `isolated-vm` package
 *   must be installed: pnpm add isolated-vm (it is an optional peer dependency).
 *   If isolated-vm is not installed, AgentNode fails with a descriptive error.
 *
 * Other supported providers: anthropic, gemini, openrouter.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/05-multi-agent.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import { createWorkflowEngine, EnvSecretsAdapter, type WorkflowDefinition } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
import { registerAiNodes } from '@f8synapse/nodes-ai';

const registry = createConfiguredNodeRegistry();
registerAiNodes(registry);

const tenantContext = {
  tenantId: 'multi-agent-tenant',
  secretsAdapter: new EnvSecretsAdapter({ tenantId: 'multi-agent-tenant' }),
};

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: registry,
  storage: { provider: 'memory' },
  secrets: { provider: 'env' },
});

const workflow: WorkflowDefinition = {
  name: 'multi-agent',
  version: '2.0',
  description: 'Agent that uses a calculator tool to answer a math question',
  startNode: 'plannerAgent',
  nodes: {
    plannerAgent: {
      id: 'plannerAgent',
      type: 'agent',
      config: {
        provider: 'openai',
        model: 'gpt-4o-mini',
        instructions: `You are a helpful assistant that can perform calculations.
When asked a math question, use the calculator tool to compute the answer,
then return the result in a clear sentence.`,
        tools: [
          {
            name: 'calculator',
            description: 'Evaluates a simple arithmetic expression and returns the numeric result',
            schema: {
              expression: {
                type: 'string',
                description: 'A safe arithmetic expression to evaluate, e.g. "2 + 2" or "100 * 3.14"',
              },
            },
            // Tool implementations run in isolated-vm — no Node.js globals available.
            // Use only standard JavaScript arithmetic and string operations.
            implementation: `
              const result = eval(expression);
              return { result: result, expression: expression };
            `,
          },
        ],
        maxIterations: 5,
        temperature: 0.2,
      },
      next: 'logResult',
      onError: 'handleError',
    },
    logResult: {
      id: 'logResult',
      type: 'log',
      config: {
        level: 'info',
        message: 'Agent completed successfully',
      },
      next: 'done',
    },
    handleError: {
      id: 'handleError',
      type: 'log',
      config: {
        level: 'warn',
        message: 'Agent failed — check OPENAI_API_KEY and isolated-vm installation',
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

// The agent input — pass the question as a variable
const inputs = {
  question: 'What is 847 multiplied by 23?',
};

async function main() {
  const result = await engine.executeWorkflow(workflow, inputs);

  console.log('Execution status:', result.status);

  const agentResult = result.results['plannerAgent'];
  if (agentResult?.success) {
    console.log('\nAgent response:', agentResult.data?.output);
    console.log('Iterations used:', agentResult.data?.iterations);
    if (agentResult.data?.fallbackUsed) {
      console.log('Note: Fallback provider was used (original provider unavailable)');
    }
  } else {
    console.log('\nAgent did not complete successfully.');
    console.log('Error:', agentResult?.error ?? 'unknown');
    console.log('Tips:');
    console.log('  1. Set OPENAI_API_KEY environment variable');
    console.log('  2. Install isolated-vm: pnpm add isolated-vm');
  }

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

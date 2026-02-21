/**
 * Example 03 — AI Generation
 *
 * Demonstrates running an AI prompt via AiCompletionNode.
 *
 * SETUP: Set the OPENAI_API_KEY environment variable before running:
 *   export OPENAI_API_KEY=sk-...
 *   npx tsx examples/03-ai-generation.ts
 *
 * If no API key is set, the node will fail gracefully with a descriptive error
 * (not a crash) — the execution status will be "completed_with_errors".
 *
 * Other supported providers: anthropic (ANTHROPIC_API_KEY),
 *   gemini (GEMINI_API_KEY), openrouter (OPENROUTER_API_KEY).
 * Change the `provider` and `model` fields below to switch.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/03-ai-generation.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 *   npm install @f8synapse/nodes-ai (if not already installed)
 */

import { createWorkflowEngine, EnvSecretsAdapter, type WorkflowDefinition } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
import { registerAiNodes } from '@f8synapse/nodes-ai';

// Build a registry with both core and AI nodes
const registry = createConfiguredNodeRegistry();
registerAiNodes(registry);

// Use EnvSecretsAdapter so the node can read OPENAI_API_KEY from environment
const tenantContext = {
  tenantId: 'ai-generation-tenant',
  secretsAdapter: new EnvSecretsAdapter({ tenantId: 'ai-generation-tenant' }),
};

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: registry,
  storage: { provider: 'memory' },
  secrets: { provider: 'env' },
});

const workflow: WorkflowDefinition = {
  name: 'ai-generation',
  version: '2.0',
  description: 'Sends a prompt to OpenAI and logs the response',
  startNode: 'generateHaiku',
  nodes: {
    generateHaiku: {
      id: 'generateHaiku',
      type: 'ai_completion',
      config: {
        provider: 'openai',
        model: 'gpt-4o-mini',
        prompt: 'Write a three-line haiku about software workflows.',
        maxTokens: 100,
        temperature: 0.7,
        systemPrompt: 'You are a creative poet who writes concise haikus.',
      },
      next: 'logResult',
      // Graceful error handling: if the AI call fails (e.g. no API key),
      // route to the error node instead of crashing
      onError: 'handleError',
    },
    logResult: {
      id: 'logResult',
      type: 'log',
      config: {
        level: 'info',
        message: 'AI generation succeeded',
      },
      next: 'done',
    },
    handleError: {
      id: 'handleError',
      type: 'log',
      config: {
        level: 'warn',
        message: 'AI generation failed — check that OPENAI_API_KEY is set in your environment',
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

  const aiResult = result.results['generateHaiku'];
  if (aiResult?.success) {
    console.log('\nGenerated haiku:\n');
    console.log(aiResult.data?.content);
    console.log('\nTokens used:', aiResult.data?.usage?.total_tokens);
  } else {
    console.log('\nAI node did not complete successfully.');
    console.log('Error:', aiResult?.error ?? 'unknown');
    console.log('Tip: export OPENAI_API_KEY=sk-... and re-run.');
  }

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

# Getting Started with F8 Synapse Engine

This guide walks you through installing the engine, creating your first workflow, and running it end-to-end. Estimated reading and follow-along time: 15 minutes.

## Prerequisites

- Node.js v22 or later
- npm, pnpm, or yarn
- TypeScript 5.x (or ts-node for running `.ts` files directly)

## Installation

Install the core engine and built-in nodes:

```bash
npm install @f8synapse/engine @f8synapse/nodes-core @f8synapse/adapter-memory
```

For AI-powered workflows, also install the AI nodes package:

```bash
npm install @f8synapse/nodes-ai
```

## Create Your First Workflow

### Step 1 — Import and create the engine

```typescript
import { createWorkflowEngine } from '@f8synapse/engine';
import { MemoryExecutionStore } from '@f8synapse/adapter-memory';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
```

`createWorkflowEngine` is the single entry point for creating a tenant-scoped engine instance. It takes two arguments:

1. **TenantContext** — at minimum `{ tenantId: string }`. The tenantId identifies this engine instance.
2. **EngineFactoryConfig** — optional configuration for storage, secrets, node registry, and more.

```typescript
const tenantContext = { tenantId: 'my-first-tenant' };

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(), // registers all 18 core nodes
  store: new MemoryExecutionStore(),            // in-memory execution store
});
```

### Step 2 — Define a workflow

Workflows are plain JSON objects. They describe a directed graph of nodes, where each node has a `type`, `config`, and an optional `next` pointer to the next node.

```typescript
import { WorkflowDefinition } from '@f8synapse/engine';

const workflow: WorkflowDefinition = {
  name: 'my-first-workflow',
  version: '1',
  description: 'A simple three-node workflow',
  startNode: 'step1',
  nodes: {
    step1: {
      id: 'step1',
      type: 'set',
      config: {
        variables: { greeting: 'Hello, World!' }
      },
      next: 'step2'
    },
    step2: {
      id: 'step2',
      type: 'log',
      config: {
        level: 'info',
        message: '{{greeting}}'
      },
      next: 'done'
    },
    done: {
      id: 'done',
      type: 'end',
      config: { success: true }
    }
  }
};
```

**Node structure:**
- `id` — unique node identifier within this workflow
- `type` — the node type string (e.g., `"set"`, `"log"`, `"end"`)
- `config` — node-specific configuration object
- `next` — (optional) ID of the next node to execute; omit to end execution

**Variable interpolation:** Use `{{variableName}}` in config strings to reference variables set by previous nodes or passed as workflow inputs.

### Step 3 — Execute the workflow

```typescript
const execution = await engine.executeWorkflow(workflow, {});

console.log('Status:', execution.status);       // "completed"
console.log('Results:', execution.results);     // { step1: {...}, step2: {...}, done: {...} }
console.log('Variables:', execution.variables); // { greeting: "Hello, World!" }
```

### Full copy-paste example

Save this as `first-workflow.ts` and run with `ts-node first-workflow.ts`:

```typescript
import { createWorkflowEngine, WorkflowDefinition } from '@f8synapse/engine';
import { MemoryExecutionStore } from '@f8synapse/adapter-memory';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

async function main() {
  // 1. Create engine
  const engine = createWorkflowEngine(
    { tenantId: 'my-first-tenant' },
    {
      nodeRegistry: createConfiguredNodeRegistry(),
      store: new MemoryExecutionStore(),
    }
  );

  // 2. Define workflow
  const workflow: WorkflowDefinition = {
    name: 'hello-world',
    version: '1',
    startNode: 'set-greeting',
    nodes: {
      'set-greeting': {
        id: 'set-greeting',
        type: 'set',
        config: { variables: { greeting: 'Hello, World!' } },
        next: 'log-greeting',
      },
      'log-greeting': {
        id: 'log-greeting',
        type: 'log',
        config: { level: 'info', message: '{{greeting}}' },
        next: 'finish',
      },
      finish: {
        id: 'finish',
        type: 'end',
        config: { success: true, output: { message: '{{greeting}}' } },
      },
    },
  };

  // 3. Execute workflow
  const execution = await engine.executeWorkflow(workflow, {});

  console.log('Status:', execution.status);
  console.log('Greeting node result:', execution.results['set-greeting']);
  console.log('Final output:', execution.results['finish']);
}

main().catch(console.error);
```

## Understanding the Result

`engine.executeWorkflow()` returns a `WorkflowExecution` object:

```typescript
interface WorkflowExecution {
  id: string;                          // Unique execution ID
  workflowId: string;                  // ID of the workflow definition
  status: 'running'                    // Still executing
         | 'completed'                 // All nodes executed successfully
         | 'completed_with_errors'     // Some nodes failed but execution continued
         | 'failed'                    // Execution halted due to an error
         | 'paused';                   // Paused at a checkpoint (for long-running workflows)
  startedAt: number;                   // Unix timestamp (ms)
  completedAt?: number;                // Unix timestamp (ms)
  results: Record<string, any>;        // Per-node output data, keyed by node ID
  variables: Record<string, any>;      // Final workflow variable state
  error?: string;                      // Top-level error message (if status === 'failed')
  nodeErrors?: NodeError[];            // Array of per-node error details
}
```

**Reading node results:** Each entry in `execution.results` is the `data` field from the node's `NodeResult`. For example, after a `log` node, `execution.results['log-greeting']` contains `{ success: true }`.

**Variables:** Nodes like `set` write into `execution.variables`. Later nodes can reference these values with `{{variableName}}` in their config.

## Adding AI Nodes

Once you've installed `@f8synapse/nodes-ai`, register the AI node registry alongside the core registry:

```typescript
import { createWorkflowEngine } from '@f8synapse/engine';
import { MemoryExecutionStore } from '@f8synapse/adapter-memory';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';
import { createAiNodeRegistry } from '@f8synapse/nodes-ai';

const coreRegistry = createConfiguredNodeRegistry();
const aiRegistry = createAiNodeRegistry();

// Merge AI nodes into core registry
aiRegistry.list().forEach((type) => {
  coreRegistry.registerByType(type, aiRegistry.get(type));
});

const engine = createWorkflowEngine(
  {
    tenantId: 'my-tenant',
    secretsAdapter: undefined, // Uses InMemorySecretsAdapter by default
  },
  {
    nodeRegistry: coreRegistry,
    store: new MemoryExecutionStore(),
    secrets: {
      provider: 'memory',
      initialData: {
        OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
      },
    },
  }
);
```

Then use the `ai_completion` node type in your workflow:

```typescript
const aiWorkflow: WorkflowDefinition = {
  name: 'ai-hello',
  version: '1',
  startNode: 'ask-ai',
  nodes: {
    'ask-ai': {
      id: 'ask-ai',
      type: 'ai_completion',
      config: {
        provider: 'openai',
        model: 'gpt-4o-mini',
        prompt: 'Write a one-sentence description of TypeScript.',
        maxTokens: 100,
        temperature: 0.7,
      },
      next: 'done',
    },
    done: {
      id: 'done',
      type: 'end',
      config: {},
    },
  },
};

const result = await engine.executeWorkflow(aiWorkflow, {});
const aiOutput = result.results['ask-ai'];
console.log('AI says:', aiOutput.content);
```

## Next Steps

- **[Node Reference](node-reference.md)** — Complete documentation for all 25 node types with config schemas and example JSON
- **[Multi-Tenant Setup](multi-tenant-setup.md)** — Configure tenant isolation, per-tenant secrets, and scoped engine instances
- **[AI Provider Configuration](ai-provider-configuration.md)** — Set up OpenAI, Anthropic, Gemini, and OpenRouter with automatic fallback

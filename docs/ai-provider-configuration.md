# AI Provider Configuration

F8 Synapse Engine supports four AI providers out of the box: OpenAI, Anthropic, Gemini, and OpenRouter. All providers are registered automatically when you call `createWorkflowEngine`. Secrets (API keys) are retrieved from the tenant's secrets adapter — never from global environment variables.

## Supported Providers

| Provider | Type string | Default model | Secret key name |
|----------|-------------|---------------|-----------------|
| OpenAI | `openai` | `gpt-4o-mini` | `OPENAI_API_KEY` |
| Anthropic | `anthropic` | `claude-3-haiku-20240307` | `ANTHROPIC_API_KEY` |
| Gemini | `gemini` | `gemini-1.5-flash` | `GEMINI_API_KEY` |
| OpenRouter | `openrouter` | `openai/gpt-4o-mini` | `OPENROUTER_API_KEY` |

The secret key name listed above is the **key** you set in your secrets adapter. The actual environment variable name depends on your adapter:
- **EnvSecretsAdapter:** `{TENANT_ID}_{KEY}` — e.g., for tenant `acme`, set `ACME_OPENAI_API_KEY`
- **InMemorySecretsAdapter:** set `{ OPENAI_API_KEY: '...' }` in `initialData`

## Basic Setup

All providers are registered by the factory when you call `createWorkflowEngine`. You only need to ensure the correct API key is available in the tenant's secrets adapter.

```typescript
import { createWorkflowEngine } from '@f8synapse/engine';
import { MemoryStore } from '@f8synapse/adapter-memory';
import { createNodeRegistry } from '@f8synapse/nodes-core';

// Environment variable approach (production)
// Set: MYAPP_OPENAI_API_KEY=sk-proj-...
const engine = createWorkflowEngine(
  { tenantId: 'myapp' },
  {
    nodeRegistry: createNodeRegistry(),
    store: new MemoryStore(),
    secrets: { provider: 'env' },
  }
);

// In-memory approach (development / testing)
const devEngine = createWorkflowEngine(
  { tenantId: 'myapp' },
  {
    nodeRegistry: createNodeRegistry(),
    store: new MemoryStore(),
    secrets: {
      provider: 'memory',
      initialData: {
        OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? '',
      },
    },
  }
);
```

Once the engine is created, use any provider in your workflow nodes by specifying `provider` in the node config:

```json
{
  "my-ai-node": {
    "id": "my-ai-node",
    "type": "ai_completion",
    "config": {
      "provider": "anthropic",
      "model": "claude-3-haiku-20240307",
      "prompt": "Summarize: {{text}}",
      "maxTokens": 200
    }
  }
}
```

## Provider-Specific Configuration

### OpenAI

**Required secret:** `OPENAI_API_KEY`

```typescript
// Environment: MYAPP_OPENAI_API_KEY=sk-proj-...
const engine = createWorkflowEngine(
  { tenantId: 'myapp' },
  {
    secrets: { provider: 'env' },
    // ... other config
  }
);
```

**Available models (examples):**
- `gpt-4o` — Best quality, higher cost
- `gpt-4o-mini` — Good quality, lower cost (default)
- `gpt-4-turbo` — Turbo variant
- `o1-mini` — Reasoning model

**Workflow usage:**

```json
{
  "openai-step": {
    "id": "openai-step",
    "type": "ai_completion",
    "config": {
      "provider": "openai",
      "model": "gpt-4o-mini",
      "prompt": "{{userPrompt}}",
      "systemPrompt": "You are a helpful assistant.",
      "maxTokens": 500,
      "temperature": 0.7
    }
  }
}
```

---

### Anthropic

**Required secret:** `ANTHROPIC_API_KEY`

```typescript
// Environment: MYAPP_ANTHROPIC_API_KEY=sk-ant-...
```

**Available models (examples):**
- `claude-3-opus-20240229` — Highest capability
- `claude-3-sonnet-20240229` — Balanced
- `claude-3-haiku-20240307` — Fastest / cheapest (default)
- `claude-sonnet-4-6` — Latest Sonnet

**Workflow usage:**

```json
{
  "claude-step": {
    "id": "claude-step",
    "type": "ai_completion",
    "config": {
      "provider": "anthropic",
      "model": "claude-3-haiku-20240307",
      "prompt": "Classify the sentiment: {{text}}",
      "maxTokens": 50,
      "temperature": 0.0
    }
  }
}
```

---

### Gemini

**Required secret:** `GEMINI_API_KEY`

```typescript
// Environment: MYAPP_GEMINI_API_KEY=AIza...
```

**Available models (examples):**
- `gemini-1.5-pro` — Most capable
- `gemini-1.5-flash` — Fast and efficient (default)
- `gemini-1.0-pro` — Legacy

**Workflow usage:**

```json
{
  "gemini-step": {
    "id": "gemini-step",
    "type": "ai_completion",
    "config": {
      "provider": "gemini",
      "model": "gemini-1.5-flash",
      "prompt": "Translate to Spanish: {{text}}",
      "maxTokens": 300
    }
  }
}
```

---

### OpenRouter

OpenRouter is an API gateway that provides access to 100+ models from multiple providers through a single API endpoint. It is also the automatic fallback target when a primary provider's API key is missing or returns an error.

**Required secret:** `OPENROUTER_API_KEY`

**Optional configuration** (for HTTP-Referer header, used for OpenRouter usage tracking):

```typescript
const tenantContext = {
  tenantId: 'myapp',
  metadata: {
    properties: {
      appUrl: 'https://myapp.com', // Sent as HTTP-Referer to OpenRouter
    },
  },
};
```

**Workflow usage:**

```json
{
  "openrouter-step": {
    "id": "openrouter-step",
    "type": "ai_completion",
    "config": {
      "provider": "openrouter",
      "model": "openai/gpt-4o-mini",
      "prompt": "{{userPrompt}}",
      "maxTokens": 500
    }
  }
}
```

OpenRouter model identifiers use the format `{provider}/{model}` (e.g., `"anthropic/claude-3-haiku"`, `"google/gemini-flash-1.5"`).

---

## Fallback Chains

F8 Synapse Engine provides two levels of automatic OpenRouter fallback:

### Level 1: Automatic node-level fallback (LlmNode, AgentNode)

`LlmNode` (type: `llm`) and `AgentNode` (type: `agent`) automatically fall back to OpenRouter when:
1. The primary provider's API key is missing from tenant secrets, OR
2. The primary provider returns a rate limit (429), auth error (401/403), or service unavailable (502/503) error

No configuration is required — this behavior is built in. The result includes a `fallback` field with metadata when fallback was used:

```typescript
const result = await engine.executeWorkflow(workflow, {});
const nodeResult = result.results['my-llm-node'];
if (nodeResult.fallback?.wasUsed) {
  console.log(`Fell back from ${nodeResult.fallback.originalProvider} to ${nodeResult.fallback.fallbackProvider}`);
}
```

To disable automatic fallback for a specific node:

```json
{
  "my-llm": {
    "type": "llm",
    "config": {
      "provider": "openai",
      "message": "...",
      "disableFallback": true
    }
  }
}
```

### Level 2: FallbackAwareProvider (adapter-level fallback)

For more control over fallback behavior, wrap any provider adapter with `FallbackAwareProvider`:

```typescript
import { createWorkflowEngine, TenantContext } from '@f8synapse/engine';
import { OpenAIAdapter } from '@f8synapse/engine/providers/openai';
import { FallbackAwareProvider, withOpenRouterFallback } from '@f8synapse/engine/providers/FallbackAwareProvider';
import { ProviderRegistry } from '@f8synapse/engine/providers/registry';
import { MemoryStore } from '@f8synapse/adapter-memory';
import { createNodeRegistry } from '@f8synapse/nodes-core';

const tenantContext: TenantContext = {
  tenantId: 'myapp',
};

// Build a custom provider registry with fallback-aware OpenAI
const providerRegistry = new ProviderRegistry();
const openaiAdapter = new OpenAIAdapter(tenantContext);

const fallbackAwareOpenAI = withOpenRouterFallback(openaiAdapter, tenantContext, {
  enabled: true,
  onFallback: (event) => {
    console.warn('Provider fallback occurred', {
      from: event.originalProvider,
      to: event.fallbackProvider,
      reason: event.reason,
    });
    // Log to your monitoring system, alert team, etc.
  },
});

providerRegistry.register('openai', fallbackAwareOpenAI);

tenantContext.providers = providerRegistry;

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createNodeRegistry(),
  store: new MemoryStore(),
  secrets: {
    provider: 'memory',
    initialData: {
      OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? '',
    },
  },
});
```

**FallbackConfig options:**

```typescript
interface FallbackConfig {
  enabled: boolean;              // Enable/disable fallback (default: true)
  retryOriginalFirst?: boolean;  // Retry original before falling back (default: false)
  retryCount?: number;           // Retries before fallback (default: 0)
  onFallback?: (event: ProviderFallbackEvent) => void; // Callback on fallback
  fallbackModel?: string;        // Override the OpenRouter model to use
}
```

### Priority-Ordered Fallback Chain

For multi-provider fallback (primary → secondary → tertiary):

```typescript
import { FallbackAwareProvider } from '@f8synapse/engine/providers/FallbackAwareProvider';
import { OpenAIAdapter } from '@f8synapse/engine/providers/openai';
import { AnthropicAdapter } from '@f8synapse/engine/providers/anthropic';
import { OpenRouterAdapter } from '@f8synapse/engine/providers/openrouter';

const tenantContext: TenantContext = { tenantId: 'myapp' };

// Chain: OpenAI -> Anthropic -> OpenRouter
const openai = new OpenAIAdapter(tenantContext);
const anthropic = new AnthropicAdapter(tenantContext);

// Wrap Anthropic with OpenRouter as its fallback
const anthropicWithFallback = new FallbackAwareProvider(anthropic, tenantContext, {
  enabled: true,
  fallbackModel: 'anthropic/claude-3-haiku',
});

// Wrap OpenAI with Anthropic (itself with OpenRouter fallback)
// Note: For true multi-provider chaining, use a custom orchestrator or
// sequential conditional nodes in your workflow.
```

For most applications, the built-in two-tier fallback (primary provider -> OpenRouter) is sufficient.

## Using AI Nodes in Workflows

All AI nodes (`ai_completion`, `llm`, `agent`, `vector_search`, `langchain`) use the engine's `TenantContext.providers` registry to resolve the provider adapter. The registry is pre-populated by `createWorkflowEngine` with all four provider adapters.

**Referencing the provider in workflow JSON:**

```json
{
  "ai-step": {
    "id": "ai-step",
    "type": "llm",
    "config": {
      "provider": "openai",
      "model": "gpt-4o-mini",
      "message": "{{userInput}}",
      "systemPrompt": "You are a helpful assistant for {{tenantName}}.",
      "maxTokens": 1000,
      "temperature": 0.7
    },
    "next": "use-result"
  }
}
```

**Output structure for `ai_completion`:**

```json
{
  "content": "The AI-generated response text",
  "usage": {
    "prompt_tokens": 42,
    "completion_tokens": 87,
    "total_tokens": 129
  },
  "model": "gpt-4o-mini",
  "provider": "openai"
}
```

**Output structure for `llm`:**

```json
{
  "output": "The AI-generated response text (or structured object)",
  "type": "text",
  "model": "gpt-4o-mini",
  "provider": "openai",
  "executedAt": "2026-02-21T00:00:00.000Z"
}
```

When using `responseFormat` for structured output, `output` is the parsed JSON object matching your schema.

## Rate Limiting

Configure per-tenant AI rate limits in `TenantContext.rateLimits`:

```typescript
const tenantContext: TenantContext = {
  tenantId: 'myapp',
  rateLimits: {
    aiRequestsPerMinute: 60,
    maxConcurrentExecutions: 10,
  },
};
```

Note: Rate limit enforcement is respected by the engine's orchestrator. Individual AI provider adapters pass the limits along for observability but rely on the provider's own rate limit responses for enforcement.

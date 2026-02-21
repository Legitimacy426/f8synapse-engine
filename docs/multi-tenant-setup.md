# Multi-Tenant Setup

F8 Synapse Engine is designed for multi-tenant applications from the ground up. Each engine instance is scoped to a single tenant — its secrets, execution store, AI providers, and HTTP adapter are completely isolated from all other tenants.

## Overview

The core isolation unit is the `TenantContext`. When you call `createWorkflowEngine`, you pass a `TenantContext` with at minimum a `tenantId`. The factory creates all adapters and providers scoped to that tenant — no static singletons, no shared state.

**One tenant = one engine instance.** In a multi-tenant application, you typically create a new engine per request or cache engine instances keyed by `tenantId`:

```typescript
import { createWorkflowEngine, TenantContext } from '@f8synapse/engine';
import { MemoryStore } from '@f8synapse/adapter-memory';
import { createNodeRegistry } from '@f8synapse/nodes-core';

// Simple per-request engine creation
function getEngineForTenant(tenantId: string) {
  const tenantContext: TenantContext = { tenantId };

  return createWorkflowEngine(tenantContext, {
    nodeRegistry: createNodeRegistry(),
    store: new MemoryStore(),
    secrets: {
      provider: 'env', // reads from {TENANT_ID}_{KEY} environment variables
    },
  });
}

const engineForCustomer123 = getEngineForTenant('customer-123');
const engineForCustomer456 = getEngineForTenant('customer-456');
```

## Creating Tenant-Scoped Engines

`createWorkflowEngine(tenantContext, config)` signature:

```typescript
import { createWorkflowEngine, TenantContext, EngineFactoryConfig } from '@f8synapse/engine';

const tenantContext: TenantContext = {
  tenantId: 'customer-123',       // Required: unique tenant identifier
  metadata: {
    name: 'Acme Corp',            // Optional: display name
    tier: 'enterprise',           // Optional: plan tier
    properties: {
      appUrl: 'https://acme.com', // Optional: used as HTTP-Referer for OpenRouter
    },
  },
};

const config: EngineFactoryConfig = {
  nodeRegistry: createNodeRegistry(),  // Node implementations
  store: new MemoryStore(),            // Execution state storage
  secrets: {
    provider: 'env',                   // 'env' | 'memory'
  },
};

const engine = createWorkflowEngine(tenantContext, config);
```

## Tenant-Isolated Secrets

Each secrets adapter is constructed with the `TenantContext` at instantiation time. The `tenantId` is baked in — secrets can only be retrieved for that specific tenant, even if the same adapter class is used across tenants.

### EnvSecretsAdapter (Production)

Reads secrets from environment variables using a strict `{TENANT_ID}_{KEY}` prefix pattern.

```typescript
// Configure via EngineFactoryConfig
const engine = createWorkflowEngine(
  { tenantId: 'customer-123' },
  {
    secrets: { provider: 'env' },
    // ... other config
  }
);
```

**How it works:**

When a node or provider calls `getSecret('OPENAI_API_KEY')` for tenant `customer-123`, the adapter looks up:

```
CUSTOMER_123_OPENAI_API_KEY
```

The tenant ID is sanitized (uppercased, non-alphanumeric characters replaced with `_`) before building the env var name. This prevents injection via tenant IDs containing special characters.

**Example environment setup for two tenants:**

```bash
# Tenant: customer-123
CUSTOMER_123_OPENAI_API_KEY=sk-proj-...
CUSTOMER_123_ANTHROPIC_API_KEY=sk-ant-...

# Tenant: customer-456
CUSTOMER_456_OPENAI_API_KEY=sk-proj-...
CUSTOMER_456_OPENROUTER_API_KEY=sk-or-...
```

Tenant `customer-456` cannot read `CUSTOMER_123_OPENAI_API_KEY` through any code path. There is no global fallback. If a prefixed key is not set, `getSecret()` returns `null`.

### InMemorySecretsAdapter (Development / Testing)

Stores secrets in-process. Scoped to a single tenant at construction time. Useful for development, testing, and scenarios where secrets come from your application layer rather than environment variables.

```typescript
import { InMemorySecretsAdapter } from '@f8synapse/engine/adapters/secrets/memory';

const tenantContext: TenantContext = { tenantId: 'customer-123' };

// Option 1: Pass initial secrets via EngineFactoryConfig
const engine = createWorkflowEngine(tenantContext, {
  secrets: {
    provider: 'memory',
    initialData: {
      OPENAI_API_KEY:    'sk-proj-...',
      ANTHROPIC_API_KEY: 'sk-ant-...',
    },
  },
  // ...
});

// Option 2: Construct the adapter directly and set on TenantContext
const secretsAdapter = new InMemorySecretsAdapter(tenantContext, {
  OPENAI_API_KEY: 'sk-proj-...',
});
await secretsAdapter.setSecret('NEW_KEY', 'value'); // Add secrets at runtime

const engine2 = createWorkflowEngine(
  { tenantId: 'customer-123', secretsAdapter },
  { /* ... */ }
);
```

**InMemorySecretsAdapter API:**

```typescript
await adapter.getSecret('OPENAI_API_KEY');       // string | null
await adapter.setSecret('NEW_KEY', 'value');     // void
await adapter.deleteSecret('OLD_KEY');           // boolean
await adapter.listSecrets();                     // string[]
await adapter.clearAll();                        // void
```

### ConvexSecretsAdapter (Production — Convex backend)

When using Convex as your backend, use the Convex secrets adapter for database-backed secret management. Secrets are stored in your Convex database and isolated by tenant via the `tenantId` field.

```typescript
import { ConvexSecretsAdapter } from '@f8synapse/adapter-convex';

const secretsAdapter = new ConvexSecretsAdapter(tenantContext, convexClient, api);
const engine = createWorkflowEngine(
  { tenantId: 'customer-123', secretsAdapter },
  { /* ... */ }
);
```

### FallbackSecretsAdapter

Chain multiple adapters: try each in order until a secret is found.

```typescript
import { FallbackSecretsAdapter } from '@f8synapse/engine/adapters/secrets';
import { InMemorySecretsAdapter } from '@f8synapse/engine/adapters/secrets/memory';
import { EnvSecretsAdapter } from '@f8synapse/engine/adapters/secrets/env';

const adapter = new FallbackSecretsAdapter([
  new InMemorySecretsAdapter(tenantContext, { OPENAI_API_KEY: 'test-key' }),
  new EnvSecretsAdapter(tenantContext),
]);
```

## Tenant-Isolated Storage

Each engine's `StorageManager` is namespaced to the tenant's `tenantId`. Workflow definitions and execution records stored for `customer-123` are never accessible to `customer-456`.

```typescript
// Memory store (development)
import { MemoryStore } from '@f8synapse/adapter-memory';
const engine = createWorkflowEngine(tenantContext, {
  store: new MemoryStore(),
  // ...
});

// Convex store (production)
import { ConvexExecutionStore } from '@f8synapse/adapter-convex';
const engine = createWorkflowEngine(tenantContext, {
  store: new ConvexExecutionStore(convexClient, api, tenantContext.tenantId),
  // ...
});
```

## Security Guarantees

The following isolation guarantees were implemented during Phase 1 (Security Hardening):

**Secret isolation:**
- `EnvSecretsAdapter.getSecret(key)` only looks up `{SANITIZED_TENANT_ID}_{KEY}`. No global fallback exists. Tenant `customer-456` cannot read `CUSTOMER_123_OPENAI_API_KEY` through any code path.
- `InMemorySecretsAdapter` is constructed per-tenant. The tenant ID is baked in at construction time — there is no per-call tenant ID argument that could be spoofed.
- `getSecret(key)` takes only the key as argument — the tenant ID cannot be overridden at call time.

**Agent / code sandbox isolation:**
- `AgentNode` tool implementations run inside `isolated-vm` with a fresh V8 isolate per invocation. Node.js globals (`process`, `require`, `fs`, `eval`, `Function`, etc.) are not exposed. `AgentNode` never falls back to `new Function()` — if `isolated-vm` is not installed, it throws an installation error.
- `CodeNode` also uses `isolated-vm` when available.

**SSRF protection:**
- All `HttpRequestNode` requests pass through `validateURL()`, which blocks RFC 1918 ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), RFC 6598 CGN range (`100.64.0.0/10`), loopback (`127.0.0.0/8`), and link-local (`169.254.0.0/16`).

**HTTP-Referer for OpenRouter:**
- The `HTTP-Referer` header is only sent when `tenantContext.metadata.properties.appUrl` is set. It is never read from `process.env`, preventing cross-tenant header injection.

## Multi-Tenant Application Pattern

A typical multi-tenant application creates one engine per request lifecycle and passes the tenant ID from your authentication layer:

```typescript
import { createWorkflowEngine } from '@f8synapse/engine';
import { MemoryStore } from '@f8synapse/adapter-memory';
import { createNodeRegistry } from '@f8synapse/nodes-core';

// In your request handler (Express, Next.js, Hono, etc.)
async function handleWorkflowRequest(req: Request) {
  const tenantId = req.headers['x-tenant-id'] as string;
  if (!tenantId) {
    throw new Error('Tenant ID required');
  }

  const engine = createWorkflowEngine(
    { tenantId },
    {
      nodeRegistry: createNodeRegistry(),
      store: new MemoryStore(),
      secrets: { provider: 'env' }, // reads TENANTID_KEY from env
    }
  );

  const result = await engine.executeWorkflow(
    req.body.workflow,
    req.body.inputs
  );

  return result;
}
```

For high-traffic applications, consider caching engine instances by `tenantId` with a TTL rather than creating one per request, since node registry initialization has a small overhead.

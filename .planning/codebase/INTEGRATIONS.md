# External Integrations

**Analysis Date:** 2026-02-21

## APIs & External Services

**Large Language Model (LLM) Providers:**
- OpenAI (GPT models)
  - SDK/Client: `openai` 6.16.0 + `@langchain/openai` 1.2.2
  - Auth: `OPENAI_API_KEY`
  - Used by: `LlmNode`, `LangChainNode`, `AgentNode`, `VectorSearchNode` (for embeddings)
  - Models: gpt-4o-mini (default), custom models supported
  - Files: `packages/nodes-ai/src/nodes/ai/LlmNode.ts`, `packages/nodes-ai/src/nodes/ai/LangChainNode.ts`, `packages/nodes-ai/src/nodes/ai/AgentNode.ts`, `packages/nodes-ai/src/nodes/ai/VectorSearchNode.ts`

- Anthropic (Claude models)
  - SDK/Client: `@langchain/anthropic` 1.3.10
  - Auth: `ANTHROPIC_API_KEY`
  - Used by: `LlmNode`, `LangChainNode`, `AgentNode`
  - Models: claude-3-haiku-20240307 (default), custom models supported
  - Files: `packages/nodes-ai/src/nodes/ai/LlmNode.ts`, `packages/nodes-ai/src/nodes/ai/LangChainNode.ts`, `packages/nodes-ai/src/nodes/ai/AgentNode.ts`

- Google Generative AI (Gemini)
  - SDK/Client: `@langchain/google-genai` 1.0.3
  - Auth: `GOOGLE_API_KEY`
  - Used by: `LlmNode`, `LangChainNode`, `AgentNode`
  - Models: gemini-1.5-flash (default), custom models supported
  - Files: `packages/nodes-ai/src/nodes/ai/LlmNode.ts`, `packages/nodes-ai/src/nodes/ai/LangChainNode.ts`, `packages/nodes-ai/src/nodes/ai/AgentNode.ts`

- OpenRouter (LLM Fallback/Aggregator)
  - SDK/Client: `@langchain/openai` 1.2.2 (OpenAI-compatible endpoint)
  - Auth: `OPENROUTER_API_KEY`
  - Used by: All LLM nodes as automatic fallback provider
  - Endpoint: `https://openrouter.ai/api/v1`
  - Purpose: Fallback when primary provider API key missing or rate limited
  - Files: `packages/nodes-ai/src/nodes/ai/LlmNode.ts`, `packages/engine/src/engine/providers/openrouter.ts`, `packages/engine/src/engine/providers/openrouter-models.ts`

**AI Framework:**
- LangChain Core
  - SDK: `@langchain/core` 1.1.15
  - Purpose: Base abstractions for LLM operations, tools, agents, messages
  - Used by: `LlmNode`, `LangChainNode`, `AgentNode`
  - Files: `packages/nodes-ai/src/nodes/ai/LlmNode.ts`, `packages/nodes-ai/src/nodes/ai/LangChainNode.ts`, `packages/nodes-ai/src/nodes/ai/AgentNode.ts`

## Data Storage

**Databases:**
- Convex (Backend-as-a-Service Database)
  - Type: Backend-as-a-Service (BAAS) - Provides database, auth, functions
  - Connection: Via `ConvexHttpClient` injected at runtime
  - Adapter: `@f8synapse/adapter-convex` package
  - Client/Implementation: Custom `ConvexExecutionStore` class
  - Auth: Convex project credentials (tenant-scoped)
  - Used for: Persistent workflow execution storage, audit logs, state management
  - Features: ACID transactions, real-time sync, automatic scaling, backup
  - Files: `packages/adapter-convex/src/ConvexExecutionStore.ts`, `packages/adapter-convex/src/ConvexSecretsAdapter.ts`

- SQLite (Optional Local Storage)
  - Type: Embedded SQL database
  - Purpose: Local development and testing
  - Client: Native SQLite support in Node.js
  - Files: `packages/engine/src/persistence/SQLiteExecutionStore.ts`

- In-Memory Storage (Development/Testing)
  - Type: In-process storage
  - Adapter: `@f8synapse/adapter-memory` package
  - Files: `packages/adapter-memory/src/MemoryExecutionStore.ts`

**Vector Database:**
- Pinecone
  - SDK/Client: `@pinecone-database/pinecone` 6.1.3
  - Auth: `PINECONE_API_KEY`
  - Used by: `VectorSearchNode` for RAG (Retrieval-Augmented Generation)
  - Features: Vector similarity search, metadata filtering, namespace support
  - Supports: Collection/index operations, query with filters, batch operations
  - Files: `packages/nodes-ai/src/nodes/ai/VectorSearchNode.ts`

**Message Queue/Caching:**
- Redis
  - SDK/Client: `ioredis` 5.9.2
  - Connection: `REDIS_URL` environment variable (default: redis://localhost:6379)
  - Used by: `QueuePublishNode` and `QueueConsumeNode` for message queuing
  - Pattern: Work queue with RPUSH (publish) and BLPOP (consume)
  - Optional dependency in `@f8synapse/nodes-core`
  - Files: `packages/nodes-core/src/nodes/integration/QueuePublishNode.ts`, `packages/nodes-core/src/nodes/integration/QueueConsumeNode.ts`, `packages/engine/src/persistence/RedisExecutionStore.ts`

## Authentication & Identity

**Auth Provider:**
- Custom Implementation (Tenant-based)
  - Implementation: Per-tenant secret management via `SecretsAdapter` interface
  - Multiple backends supported:
    - Environment Variables (development)
    - AWS Secrets Manager (production)
    - HashiCorp Vault (enterprise)
  - Configuration: `VAULT_PROVIDER` environment variable
  - Files: `packages/adapter-memory/src/InMemorySecretsAdapter.ts`, `packages/adapter-convex/src/ConvexSecretsAdapter.ts`, `packages/engine/src/config/env.ts`

**Secret Storage Backends:**
- Environment Variables (Default)
  - Provider: environment
  - Scope: Process-level environment variables

- AWS Secrets Manager (Production)
  - Provider: aws
  - Configuration: `VAULT_AWS_REGION`
  - Supports: Tenant-scoped secret isolation

- HashiCorp Vault (Enterprise)
  - Provider: hashicorp
  - Configuration: `VAULT_HASHICORP_ENDPOINT`, `VAULT_HASHICORP_TOKEN`
  - Supports: Advanced secret management and encryption

## Monitoring & Observability

**Error Tracking:**
- Sentry (Optional)
  - Configuration: `SENTRY_DSN` environment variable
  - Purpose: Error and exception tracking in production
  - Status: Optional integration

**Logs:**
- Built-in Logger
  - Approach: Structured logging throughout codebase
  - Log Levels: debug, info, warn, error
  - Configuration: `LOG_LEVEL` environment variable
  - Implementation: `packages/engine/src/utils/logger.ts`

**Metrics:**
- Prometheus-compatible Metrics (Optional)
  - Configuration: `ENABLE_METRICS` (default: true), `METRICS_PORT` (default: 9090)
  - Purpose: System and performance monitoring
  - Files: `packages/engine/src/observability/`

## CI/CD & Deployment

**Hosting:**
- Any Node.js hosting platform (AWS, Vercel, Heroku, Docker, etc.)
- Requirement: Node.js v22

**CI Pipeline:**
- Turborepo caching enabled
- Scripts defined in root `package.json`:
  - `pnpm build` - Build all packages
  - `pnpm test` - Run all tests
  - `pnpm lint` - Lint all packages
  - `pnpm type-check` - Type check all packages
  - `pnpm pubcheck` - Validate package publishing configuration
- Changeset-based versioning for monorepo releases

## Environment Configuration

**Required env vars (for full functionality):**
- `NODE_ENV` - Runtime environment
- `OPENAI_API_KEY` OR `ANTHROPIC_API_KEY` OR `GOOGLE_API_KEY` OR `OPENROUTER_API_KEY` - At least one LLM provider
- `PINECONE_API_KEY` - For vector search features
- `REDIS_URL` - For queue operations

**Optional env vars:**
- `SENTRY_DSN` - Error tracking
- `N8N_BASE_URL` + `N8N_API_KEY` - n8n automation integration
- `VAULT_HASHICORP_ENDPOINT` + `VAULT_HASHICORP_TOKEN` - Enterprise secret management
- `VAULT_AWS_REGION` - AWS Secrets Manager region

**Secrets location:**
- Tenant-scoped secrets via `SecretsAdapter` interface
- Default implementations in `@f8synapse/adapter-memory` and `@f8synapse/adapter-convex`
- Environment variables or cloud-based secret managers (AWS, HashiCorp)

## Webhooks & Callbacks

**Incoming:**
- None detected in current codebase

**Outgoing:**
- n8n Integration Potential
  - Base URL: `N8N_BASE_URL` environment variable (default: http://localhost:5678)
  - API Key: `N8N_API_KEY`
  - Status: Configuration present, integration not yet implemented
  - Files: `packages/engine/src/config/env.ts`

## Integration Patterns

**Provider Registry:**
- Centralized provider registry at `packages/engine/src/engine/providers/registry.ts`
- Supports pluggable LLM providers with fallback chain
- Files: `packages/engine/src/engine/providers/` directory

**Tenant Context & Multi-tenancy:**
- `TenantContext` interface carries tenant ID, secrets adapter, and execution context
- Used across all node types for tenant-scoped API access
- Enables multi-tenant operation with isolated credentials and execution state
- Files: `packages/engine/src/types/`, `packages/nodes-ai/src/nodes/ai/VectorSearchNode.ts`

**Fallback Chain:**
- Primary provider attempts first
- Automatic fallback to OpenRouter if:
  - Primary API key missing
  - Primary provider rate limited (429 errors)
  - Primary provider authentication fails (401/403)
  - Primary provider service unavailable (502/503)
- Fallback metadata included in response for observability
- Files: `packages/nodes-ai/src/nodes/ai/LlmNode.ts`, `packages/engine/src/engine/providers/FallbackAwareProvider.ts`

---

*Integration audit: 2026-02-21*

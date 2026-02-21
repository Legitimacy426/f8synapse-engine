# Technology Stack

**Analysis Date:** 2026-02-21

## Languages

**Primary:**
- TypeScript 5.9.3 - Core language for all packages
- JavaScript (ES2022) - Runtime output target

**Secondary:**
- YAML - Workspace and configuration

## Runtime

**Environment:**
- Node.js v22 (specified in `.nvmrc`)

**Package Manager:**
- pnpm 10.14.0 - Monorepo package manager
- Lockfile: `pnpm-lock.yaml` (present)

## Frameworks

**Monorepo Management:**
- Turborepo 2.8.9 - Build orchestration and caching
- pnpm workspaces - Workspace configuration in `pnpm-workspace.yaml`

**Testing:**
- Vitest 3.0.0 - Unit test runner (used in `@f8synapse/engine` package)
- Coverage: `@vitest/coverage-v8` 3.0.0 - Test coverage reporting

**Build/Dev:**
- tsdown 0.20.1 - TypeScript bundler (all packages)
- TypeScript 5.9.3 - Type checking with `tsc --noEmit`

**Code Quality:**
- Prettier 3.8.0 - Code formatting (root level)
- publint 0.3.17 - Package publishing lint check (all packages)

## Key Dependencies

**Critical:**
- zod 4.3.5 - Schema validation (used in `@f8synapse/engine` and `@f8synapse/nodes-ai`)
- @langchain/core 1.1.15 - AI framework core abstractions
- @langchain/openai 1.2.2 - LangChain OpenAI integration
- @langchain/anthropic 1.3.10 - LangChain Anthropic/Claude integration
- @langchain/google-genai 1.0.3 - LangChain Google Gemini integration
- openai 6.16.0 - Direct OpenAI SDK (for embeddings in `VectorSearchNode`)

**Data & Infrastructure:**
- @pinecone-database/pinecone 6.1.3 - Vector database client (`nodes-ai` package)
- ioredis 5.9.2 - Redis client (queue operations in `nodes-core`, optional in `nodes-core`)
- isolated-vm 6.0.2 - Optional sandboxed JavaScript execution (`nodes-core`)

**Internal Workspace Dependencies:**
- All packages use workspace:* protocol for internal dependencies
- Core: `@f8synapse/engine` is the base dependency for all node packages
- Adapters depend on: `@f8synapse/engine`

## Configuration

**Environment:**
- Environment variables defined in `src/config/env.ts` using Zod schema validation
- Runtime configuration loaded via `getEnv()` function with validation

**Key Environment Variables:**
- `NODE_ENV` - development | staging | production
- `LOG_LEVEL` - debug | info | warn | error
- `OPENAI_API_KEY` - OpenAI API authentication
- `ANTHROPIC_API_KEY` - Anthropic/Claude API authentication
- `GOOGLE_API_KEY` - Google Gemini API authentication
- `OPENROUTER_API_KEY` - OpenRouter fallback provider
- `PINECONE_API_KEY` - Pinecone vector database authentication
- `REDIS_URL` - Redis connection string (for queue operations)
- `N8N_BASE_URL` - n8n automation platform URL
- `N8N_API_KEY` - n8n API authentication
- `VAULT_PROVIDER` - Secret storage backend: environment | aws | hashicorp
- `VAULT_AWS_REGION` - AWS Secrets Manager region
- `VAULT_HASHICORP_ENDPOINT` - HashiCorp Vault endpoint
- `VAULT_HASHICORP_TOKEN` - HashiCorp Vault token
- `MAX_WORKFLOW_TIMEOUT` - Default: 300000ms (5 minutes)
- `MAX_WORKFLOW_SIZE` - Default: 1048576 bytes (1MB)
- `MAX_EXECUTION_HISTORY` - Default: 1000
- `ENABLE_VAULT_ENCRYPTION` - Default: true
- `ALLOWED_EXTERNAL_URLS` - Comma-separated URL whitelist for external requests
- `RATE_LIMIT_REQUESTS` - Default: 1000 requests
- `RATE_LIMIT_WINDOW` - Default: 60000ms (1 minute)
- `ENABLE_METRICS` - Default: true
- `METRICS_PORT` - Default: 9090
- `SENTRY_DSN` - Error tracking endpoint (optional)
- `TEST_MODE` - Enables test mode functionality
- `TEST_TIMEOUT` - Default: 30000ms

**Build:**
- `tsconfig.json` - Root TypeScript configuration
  - Target: ES2022
  - Module: ESNext with bundler resolution
  - Strict mode enabled
  - Source maps and declarations enabled
- `tsdown.config.ts` - Build configuration in individual packages

**Monorepo Build:**
- `turbo.json` - Turborepo task configuration with:
  - build task with outputs: dist/**
  - dev task with persistent flag (no caching)
  - test task depends on build
  - type-check task depends on build
  - pubcheck task for package validation

## Platform Requirements

**Development:**
- Node.js v22
- pnpm 10.14.0
- Git (for monorepo management)
- Standard POSIX shell

**Production:**
- Node.js v22
- pnpm 10.14.0 (for CI/CD pipelines)
- Deployment target: Any platform supporting Node.js (cloud platforms, containers, bare metal)

**Optional Services:**
- Redis (for queue operations)
- Pinecone (for vector search capabilities)
- AWS Secrets Manager (for secret management)
- HashiCorp Vault (for secret management)
- Sentry (for error tracking)
- OpenRouter (for fallback LLM access)

---

*Stack analysis: 2026-02-21*

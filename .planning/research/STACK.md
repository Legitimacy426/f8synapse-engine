# Stack Research

**Domain:** TypeScript AI Workflow Engine — MCP + A2A + Security + Testing milestone
**Researched:** 2026-02-21
**Confidence:** MEDIUM-HIGH (see per-area confidence below)

---

## Context: What Already Exists

This is an additive milestone. The existing stack is locked and not re-researched:

| Already Present | Version |
|----------------|---------|
| TypeScript | 5.9.3 |
| Node.js | v22 |
| pnpm | 10.14.0 |
| Turborepo | 2.8.9 |
| Vitest | ~3.x (pinned in devDeps as `^3.0.0`) |
| tsdown | 0.20.x |
| Zod | v4.3.5 |
| isolated-vm | 6.0.2 (optional dep) |
| ioredis | 5.9.2 |
| LangChain integrations | various |
| Pinecone | 6.1.3 |

Everything below is **new additions** for this milestone.

---

## Recommended Stack

### MCP Integration

| Library | Version | Purpose | Why Recommended |
|---------|---------|---------|-----------------|
| `@modelcontextprotocol/sdk` | `^1.27.0` | MCP client AND server | Official Anthropic SDK. Implements the full MCP spec including `McpServer`, `Client`, tools, resources, prompts. Supports stdio, Streamable HTTP, and SSE transports. v1.27.0 is latest stable (Feb 2026). v2 pre-alpha is not production-ready. |

**Confidence:** HIGH — verified against official GitHub releases (Feb 16, 2026 = v1.27.0) and official docs.

**Zod Compatibility Note:** `@modelcontextprotocol/sdk` v1.27.0 internally imports from `zod/v4` and is compatible with Zod v3.25+ and Zod v4.x. Since f8synapse-engine already uses Zod v4.3.5, there is no version conflict. The SDK will resolve correctly with pnpm's deduplication.

**Transport Choices for f8synapse-engine:**
- Use `StdioServerTransport` when the engine exposes itself as an embeddable MCP server (called by Claude Desktop, Cursor, etc.)
- Use `StreamableHTTPServerTransport` when the engine needs HTTP-based MCP exposure (multi-tenant server context)
- Use `Client` + `StreamableHTTPClientTransport` for the MCP tool node (engine calling external MCP servers)

**What a new package looks like:**
```
packages/
  nodes-mcp/        ← new package for MCP client node + MCP server exposure
    src/
      McpToolNode.ts        ← outbound: calls external MCP servers
      McpServerExposure.ts  ← inbound: exposes engine as an MCP server
```

---

### A2A (Agent-to-Agent) Protocol

| Library | Version | Purpose | Why Recommended |
|---------|---------|---------|-----------------|
| `@a2a-js/sdk` | `^0.3.10` | A2A client and server | Official JavaScript SDK from the a2aproject (Linux Foundation / Google origin). Implements A2A Protocol Specification v0.3.0. Supports JSON-RPC, HTTP+JSON/REST, and gRPC transports. Latest: 0.3.10 (Feb 2026). 66+ dependent projects on npm. |

**Confidence:** MEDIUM — SDK is official per a2aproject GitHub org, version verified via npm search. Protocol is at v0.3 — still maturing. The spec could shift before 1.0.

**Protocol status:** A2A is an open protocol under Linux Foundation, contributed by Google, with support from 50+ technology partners (Atlassian, Salesforce, SAP, Workday, etc.). This is a real emerging standard, not a toy project. However at v0.3 it should be treated as stabilizing, not stable.

**Recommended transport for f8synapse-engine:** HTTP+JSON/REST — fits the embeddable npm package model. Do NOT use gRPC as a default (adds heavy dependencies). gRPC is opt-in for performance-sensitive deployments.

**What a new package looks like:**
```
packages/
  nodes-a2a/        ← new package for A2A agent discovery + task delegation
```

---

### Security: Replacing `new Function()` in AgentNode

The current `AgentNode` implementation uses `new Function()` to execute dynamic code. This is an RCE vulnerability — it executes untrusted strings in the main Node.js process with full access to the runtime.

**Recommended:** Keep `isolated-vm` (already a dependency) as the sandbox. The fix is to route `AgentNode`'s code execution through `isolated-vm` instead of `new Function()`.

| Library | Version | Purpose | Why Recommended |
|---------|---------|---------|-----------------|
| `isolated-vm` | `^6.0.2` (already present) | Sandboxed JS execution | Already in `nodes-core` as an optional dependency. Uses V8's native Isolate API — the strongest available sandbox in Node.js without spawning a child process. The alternative `vm2` had a critical CVE (CVSS 9.8) disclosed in early 2026 and is effectively abandoned. |

**Confidence:** HIGH for using isolated-vm over alternatives. MEDIUM for the caveat that isolated-vm is "in maintenance mode" — new features are unlikely but it remains the best available option in-process. No critical CVEs disclosed against isolated-vm itself.

**What NOT to use:**
- `vm2` — Critical sandbox escape CVE-2026-22709 (CVSS 9.8). Maintainer abandoned it. Do not use.
- `safer-eval` / `safe-eval` — npm packages, not meaningfully safer. All rely on Node `vm` module which Node's own documentation states is NOT a security boundary.
- `new Function()` directly — no isolation whatsoever.
- Node `vm` module directly — official Node docs warn it is not a security sandbox.

**UUID generation:** Replace any `uuid` package usage with `node:crypto`'s `randomUUID()`. Available since Node.js v14.17 and ~3x faster than the `uuid` npm package (350ns vs 1030ns). Since the engine targets Node.js v22, this is a zero-cost drop-in.

```typescript
// Instead of: import { v4 as uuidv4 } from 'uuid'
import { randomUUID } from 'node:crypto'
const id = randomUUID() // UUID v4, cryptographically secure
```

If UUID v7 (time-ordered) is needed for database insertion ordering: use `uuid` npm package v10+ which supports v7. But for workflow/node IDs, v4 from `node:crypto` is correct.

---

### ESLint Setup (Currently Missing)

The monorepo currently has no ESLint configuration. Prettier is present but linting is absent.

| Library | Version | Purpose | Why Recommended |
|---------|---------|---------|-----------------|
| `eslint` | `^10.0.1` | JavaScript/TypeScript linting | ESLint v10 was released February 2026. It removes the legacy eslintrc system entirely (flat config only). Node.js v22 satisfies ESLint v10's requirement of `^20.19.0 \|\| ^22.13.0 \|\| >=24`. |
| `typescript-eslint` | `^8.56.0` | TypeScript support for ESLint | The monorepo package that bundles `@typescript-eslint/parser` + `@typescript-eslint/eslint-plugin`. v8.56.0 supports ESLint `^8.57.0 \|\| ^9.0.0 \|\| ^10.0.0`. |
| `eslint-plugin-security` | `^3.0.1` | Security vulnerability detection | Detects unsafe patterns: eval, `new Function()`, non-literal RegExp, unsafe child_process calls. Critical for a multi-tenant engine. From eslint-community (maintained). |
| `@eslint/js` | `^10.0.1` | Recommended JS rules base config | Provides `recommended` JS rules config in flat config format. |
| `globals` | `^16.0.0` | Environment globals (node, browser) | Required for flat config to declare global environments. |

**Confidence:** HIGH — ESLint v10 release verified from official blog (Feb 2026). typescript-eslint v8.56.0 verified as latest from npm (Feb 21, 2026). ESLint v10 + typescript-eslint v8 compatibility confirmed via typescript-eslint's own docs.

**Flat config setup pattern for this monorepo:**

```javascript
// eslint.config.mjs (root)
import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import security from 'eslint-plugin-security'

export default tseslint.config(
  eslint.configs.recommended,
  tseslint.configs.recommended,
  security.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,  // v8 project service — no tsconfigRootDir needed
      }
    },
    rules: {
      'no-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-explicit-any': 'warn',
    }
  }
)
```

Each package gets a minimal `eslint.config.mjs` that extends the root or re-uses shared config. Run via Turborepo: `turbo run lint`.

**What NOT to use:**
- `.eslintrc.*` files — removed in ESLint v10, do not use even for compatibility
- ESLint v9 — v10 is out and Node.js v22 is supported. No reason to pin at v9.
- `@typescript-eslint/parser` directly — use the `typescript-eslint` monorepo package which bundles everything

---

### Testing Infrastructure Upgrade

The project uses Vitest v3 (pinned at `^3.0.0`). Vitest v4 is now the current major release.

**Recommendation: Upgrade to Vitest v4.0.x**

| Library | Version | Purpose | Why |
|---------|---------|---------|-----|
| `vitest` | `^4.0.18` | Unit + integration testing | v4 is current stable (Feb 2026). V8 coverage provider uses AST-based remapping — significantly more accurate coverage numbers. Going from 6% to meaningful coverage will be easier to track accurately with v4's improved coverage. |
| `@vitest/coverage-v8` | `^4.0.18` | Code coverage | Must match vitest version. AST-based V8 coverage is now the default-quality option; no need for Istanbul unless you prefer it. |

**Confidence:** HIGH — Vitest v4.0.18 confirmed as latest from npm (Feb 2026). v4 announcement blog verified at vitest.dev. V8 coverage AST remapping improvement is documented.

**Migration notes from v3 to v4:**
- `coverage.ignoreEmptyLines` option is removed (no action needed if unused)
- `coverage.experimentalAstAwareRemapping` is removed (it's now the default)
- V8 coverage reports may show different (more accurate) numbers vs v3
- No workspace file changes needed — the existing `vitest run` scripts still work

**Coverage threshold strategy to get from 6% to meaningful coverage:**

Start conservative, ratchet up:
```typescript
// vitest.config.ts (root, for aggregate coverage)
coverage: {
  provider: 'v8',
  thresholds: {
    lines: 40,       // Phase 1 target
    functions: 40,
    branches: 30,
    statements: 40,
  },
  include: ['packages/*/src/**'],
  exclude: ['packages/*/src/**/*.d.ts', 'packages/*/src/index.ts'],
}
```

---

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `express` | `^5.0.3` | HTTP server for MCP/A2A exposure | Only if adding HTTP transport to MCP server exposure or A2A server. Express 5 is now stable (Oct 2024). Alternatives: Hono (lighter, edge-compatible — prefer for new packages). |
| `hono` | `^4.x` | Lightweight HTTP framework | Preferred over Express for new `nodes-mcp` and `nodes-a2a` packages if HTTP transport is needed. Works in Node.js, edge runtimes, Cloudflare Workers. No breaking changes between 3.x and 4.x for basic routing. |

**Confidence for Hono:** MEDIUM — widely used, production proven, but version not verified via official docs for this writeup.

---

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| `@modelcontextprotocol/sdk` | `@langchain/mcp-adapters` | Only if you want MCP tools surfaced as LangChain tools natively. Can layer on top of the official SDK. Not a replacement. |
| `@a2a-js/sdk` | Build A2A from scratch using HTTP + JSON Schema | If A2A spec stabilizes significantly and the SDK hasn't kept up. Not recommended now — the SDK handles AgentCard, task lifecycle, and discovery correctly. |
| `@a2a-js/sdk` | `@dexwox-labs/a2a-node` | A community SDK with more TypeScript features. Use if official SDK lacks specific features needed. But official SDK from a2aproject org is the right default. |
| `isolated-vm` | Riza (cloud-based) | If on-premise isolation is insufficient and cloud execution is acceptable. Riza runs code in completely isolated cloud infrastructure. Only for high-risk user code. |
| `isolated-vm` | gVisor + Docker | For maximum isolation if deploying on infrastructure you control. Overkill for an npm library. |
| `eslint` v10 | `oxlint` | If ESLint performance is a CI bottleneck. Oxlint is 50-100x faster but lacks the full plugin ecosystem. Run both: oxlint for fast feedback, ESLint for thoroughness. Not needed now at current scale. |
| `vitest` v4 | `jest` | Jest has broader ecosystem support but slower cold-start. Vitest v4 is the right choice given existing Vite-aligned toolchain (tsdown uses Vite under the hood). |
| `node:crypto.randomUUID()` | `uuid` npm package | Only if UUID v7 (time-ordered) is specifically required for database insertion ordering. For workflow IDs, node:crypto is sufficient and dependency-free. |

---

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| `vm2` | Critical CVE-2026-22709 (CVSS 9.8), maintainer abandoned the project | `isolated-vm` (already in deps) |
| `new Function()` for untrusted code | No isolation — full RCE in the Node.js process | `isolated-vm` with memory/timeout limits |
| `safer-eval` / `safe-eval` npm packages | Both rely on Node's `vm` module internally. Node docs explicitly state `vm` is NOT a security boundary | `isolated-vm` |
| `.eslintrc` format | Removed entirely in ESLint v10. Any file using this format will be silently ignored | `eslint.config.mjs` flat config |
| `eslint-plugin-security-node` (separate package) | Community package, last updated 2+ years ago. The `eslint-community/eslint-plugin-security` is the actively maintained canonical option | `eslint-plugin-security` from eslint-community |
| MCP SDK v2 pre-alpha | Not production ready. v1.x stable until v2 ships officially (anticipated Q1 2026, may slip) | `@modelcontextprotocol/sdk@^1.27.0` |

---

## Stack Patterns by Variant

**If exposing engine as an MCP server (inbound):**
- Use `McpServer` from `@modelcontextprotocol/sdk/server/mcp.js`
- Use `StdioServerTransport` for CLI embedding (Claude Desktop, Cursor)
- Use `StreamableHTTPServerTransport` for HTTP embedding (web apps, APIs)
- Publish as a new package: `@f8synapse/mcp-server`

**If implementing MCP tool node (outbound — engine calls external tools):**
- Use `Client` from `@modelcontextprotocol/sdk/client/index.js`
- Use `StreamableHTTPClientTransport` for HTTP-based tool servers
- Use `StdioClientTransport` for locally spawned tool processes
- Add to existing `nodes-ai` or create `nodes-mcp` package

**If implementing A2A agent delegation:**
- Use `@a2a-js/sdk` server side to advertise engine as an A2A agent via AgentCard
- Use `@a2a-js/sdk` client side to discover and delegate to other A2A agents
- Create `nodes-a2a` package for the A2A node type

**If on ESLint v9 already:**
- Skip v9 — upgrade directly to v10. ESLint v10 is released (Feb 2026), typescript-eslint v8.56.0 supports it, Node.js v22 satisfies the runtime requirement. There is no reason to pin at v9 for this project.

---

## Version Compatibility Matrix

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `@modelcontextprotocol/sdk@1.27.0` | `zod@^4.3.5` | SDK internally uses zod/v4. Compatible with project's existing Zod v4. Confirmed in SDK changelog. |
| `eslint@10.0.x` | `typescript-eslint@8.56.0` | typescript-eslint explicitly supports `^10.0.0`. Confirmed at typescript-eslint.io/users/dependency-versions/. |
| `eslint@10.0.x` | Node.js v22 | ESLint v10 requires `^20.19.0 \|\| ^22.13.0 \|\| >=24`. Node.js v22 satisfies this. |
| `vitest@4.0.18` | `@vitest/coverage-v8@4.0.18` | Must be same major.minor.patch version. |
| `@a2a-js/sdk@0.3.10` | Node.js v22 | No minimum Node.js version documented, but ES2022+ features are used. Node.js v22 is compatible. |
| `isolated-vm@6.0.2` | Node.js v22 | Already in production use in nodes-core. Verified working. |

---

## Installation

```bash
# MCP Integration (new package: packages/nodes-mcp)
pnpm add @modelcontextprotocol/sdk --filter @f8synapse/nodes-mcp

# A2A Integration (new package: packages/nodes-a2a)
pnpm add @a2a-js/sdk --filter @f8synapse/nodes-a2a

# ESLint (root devDependencies — runs across all packages)
pnpm add -Dw eslint @eslint/js typescript-eslint eslint-plugin-security globals

# Vitest upgrade (each package that has tests)
pnpm add -D vitest@^4.0.18 @vitest/coverage-v8@^4.0.18 --filter @f8synapse/engine
# Repeat for each package with tests

# No new install needed for:
# - isolated-vm (already in nodes-core)
# - node:crypto.randomUUID() (Node.js built-in)
# - Prettier (already at root)
```

---

## Sources

- [modelcontextprotocol/typescript-sdk GitHub](https://github.com/modelcontextprotocol/typescript-sdk) — version v1.27.0 confirmed, Zod v4 compatibility, transport types. HIGH confidence.
- [MCP Build Server Docs](https://modelcontextprotocol.io/docs/develop/build-server) — TypeScript server/client usage patterns. HIGH confidence.
- [a2aproject/a2a-js GitHub](https://github.com/a2aproject/a2a-js) — official A2A JS SDK, transports, AgentCard. MEDIUM confidence (protocol at v0.3).
- [@a2a-js/sdk npm search result](https://www.npmjs.com/package/@a2a-js/sdk) — version 0.3.10, 66 dependents. MEDIUM confidence.
- [ESLint v10.0.0 release blog](https://eslint.org/blog/2026/02/eslint-v10.0.0-released/) — breaking changes, Node.js requirements. HIGH confidence.
- [typescript-eslint dependency versions](https://typescript-eslint.io/users/dependency-versions/) — ESLint v10 support confirmed, v8.56.0 current. HIGH confidence.
- [Vitest 4.0 announcement](https://vitest.dev/blog/vitest-4) — v4.0.18 latest, browser mode stable, V8 AST coverage. HIGH confidence.
- [Vitest migration guide](https://vitest.dev/guide/migration.html) — v3 to v4 breaking changes for coverage. HIGH confidence.
- [vm2 CVE-2026-22709](https://www.endorlabs.com/learn/cve-2026-22709-critical-sandbox-escape-in-vm2-enables-arbitrary-code-execution) — CVSS 9.8 sandbox escape. HIGH confidence (security advisory).
- [Riza isolated-vm comparison](https://riza.io/compare/isolated-vm-alternative) — isolated-vm in maintenance mode caveat. MEDIUM confidence (vendor source).
- [MDN crypto.randomUUID](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) — Web standard, Node.js v22 available. HIGH confidence.
- [eslint-plugin-security npm](https://www.npmjs.com/package/eslint-plugin-security) — v3.0.1 latest, eslint-community maintained. MEDIUM confidence (npm page inaccessible, from search result).

---

## Confidence Summary

| Area | Confidence | Reason |
|------|------------|--------|
| MCP SDK selection and version | HIGH | Official releases verified on GitHub Feb 2026 |
| MCP SDK + Zod v4 compatibility | HIGH | SDK changelog explicitly documents zod/v4 backwards compat |
| A2A SDK selection | MEDIUM | Official org SDK, but protocol is v0.3 — still maturing |
| A2A SDK version (0.3.10) | MEDIUM | From npm search result summary, not direct package page |
| ESLint v10 + typescript-eslint v8 | HIGH | Both official sites verified Feb 2026 |
| Vitest v4 | HIGH | Official announcement and npm confirmed |
| isolated-vm for security | HIGH | vm2 CVE documented, isolated-vm is the established alternative |
| Hono framework recommendation | MEDIUM | Based on ecosystem knowledge, official docs not checked |

---

*Stack research for: f8synapse-engine MCP + A2A + Security + Testing milestone*
*Researched: 2026-02-21*

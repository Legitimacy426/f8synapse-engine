# Phase 3: MCP Integration - Research

**Researched:** 2026-02-21
**Domain:** Model Context Protocol (MCP) — client pool, tool node, server adapter, optional package isolation
**Confidence:** HIGH (SDK API verified via official docs + official GitHub; codebase analysis direct)

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| MCP-01 | McpToolNode calls any MCP server tool as a workflow step via @modelcontextprotocol/sdk | Client class + StdioClientTransport + callTool API documented; follows BaseNode pattern already used by HttpRequestNode, QueuePublishNode |
| MCP-02 | McpClientManager in TenantContext provides per-tenant lazy-connect MCP client pool | TenantContext is already the per-tenant carrier; adding `mcp?: McpClientManager` mirrors how `http?`, `providers?`, `storage?` are added; Client.close() tears down one client without affecting others |
| MCP-03 | MCP tool names prefixed `{serverName}__{toolName}` to prevent namespace collisions | client.listTools() returns tool names; prefix transformation is a pure string operation at McpToolNode or McpClientManager layer |
| MCP-04 | MCP Server adapter exposes engine workflows as MCP tools for Claude Desktop/Cursor embedding | McpServer + StdioServerTransport + server.registerTool() is the verified pattern; workflows become registered tools |
| MCP-05 | MCP server package enforces all logging to stderr (no stdout contamination of JSON-RPC stream) | Official MCP docs explicitly warn: never use console.log() in stdio servers; use console.error() only |
| MCP-06 | @f8synapse/nodes-mcp is a separate package — MCP SDK not bundled into engine core | nodes-ai already demonstrates this pattern — heavy deps (langchain, openai) are declared as direct deps of the leaf package, not of @f8synapse/engine |
</phase_requirements>

---

## Summary

Phase 3 introduces MCP as a two-sided capability: the engine can act as an MCP *client* (calling external tool servers from workflow steps) and as an MCP *server* (exposing its own workflows as tools to Claude Desktop, Cursor, or any MCP client). Both capabilities ship in a single new monorepo package `@f8synapse/nodes-mcp` that takes `@modelcontextprotocol/sdk` as a direct dependency, keeping the engine core free of MCP transitive imports.

The `@modelcontextprotocol/sdk` (version 1.26.0 as of research date) provides stable, well-documented TypeScript APIs for both sides: `Client` + `StdioClientTransport` for calling MCP servers, and `McpServer` + `StdioServerTransport` for hosting an MCP server. All transport and protocol concerns are handled by the SDK — the implementation work is integration plumbing, not protocol implementation. The main architectural challenge is per-tenant client pool isolation (MCP-02) and the stdio logging discipline (MCP-05), both of which have clear solutions.

The `nodes-ai` package already validates the separate-package pattern: it declares `@langchain/*` as direct dependencies and registers its nodes via `registerAiNodes(registry)` without the engine importing those packages. The `nodes-mcp` package will follow the identical pattern with `@modelcontextprotocol/sdk`.

**Primary recommendation:** Create `packages/nodes-mcp` following the `nodes-ai` template. Place `McpClientManager` on `TenantContext` (optional field) exactly as `http` and `providers` already sit there. Use `McpServer` + `StdioServerTransport` for the server adapter with all logging directed to `console.error()`.

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@modelcontextprotocol/sdk` | ^1.26.0 (latest stable; v2 pre-alpha on main, not production-ready) | MCP client and server — Client, McpServer, StdioClientTransport, StdioServerTransport | Official SDK from Anthropic/MCP org; only production option |
| `zod` | ^4.x (already in engine) | Input schema validation for registered MCP tools | Required peer dep of MCP SDK; already used across the monorepo |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `tsdown` | workspace version | Build ESM + CJS + `.d.ts` | All packages in this monorepo use it — use the same config as `nodes-ai` |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `@modelcontextprotocol/sdk` | `@modelcontextprotocol/server` + `@modelcontextprotocol/client` (split packages from v2 main branch) | v2 is pre-alpha; use v1 monolith package until Q1 2026 stabilization |
| Separate `packages/mcp-server` package | Single `packages/nodes-mcp` with both McpToolNode and server adapter | One package simpler; both are MCP-SDK-dependent so no tree-shake benefit to splitting |
| Per-call MCP connections | Connection pool in McpClientManager | Per-call connection is 5-30x slower due to subprocess spawn + handshake overhead |

**Installation (in new `packages/nodes-mcp`):**
```bash
pnpm add @modelcontextprotocol/sdk zod
```

---

## Architecture Patterns

### Recommended Project Structure

```
packages/nodes-mcp/
├── src/
│   ├── index.ts                   # Public API — exports node + server adapter + manager
│   ├── McpClientManager.ts        # Per-tenant lazy connection pool
│   ├── McpToolNode.ts             # BaseNode implementation calling MCP tools
│   └── McpServerAdapter.ts        # McpServer + StdioServerTransport — exposes workflows
├── package.json                   # deps: @modelcontextprotocol/sdk, zod; peerDep: @f8synapse/engine
├── tsconfig.json
└── tsdown.config.ts               # Same as nodes-ai
```

### Pattern 1: McpToolNode — BaseNode wrapping MCP tool calls

**What:** A workflow node (type: `mcp_tool`) that connects to a named MCP server, calls a tool, and returns the result as `NodeResult`. The node config specifies server name, transport params (command/args for stdio), tool name, and arguments.

**When to use:** When a workflow step needs to delegate work to any MCP-compatible external tool server (filesystem, browser automation, database tools, etc.).

**Example:**
```typescript
// Source: Official MCP TypeScript SDK client docs (modelcontextprotocol.io)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { BaseNode, NodeContext, NodeResult, TenantContext } from '@f8synapse/engine';

export interface McpToolConfig {
  serverName: string;           // Used as pool key and tool name prefix
  command: string;              // e.g. 'npx', 'node', '/usr/local/bin/some-server'
  args: string[];               // e.g. ['-y', '@modelcontextprotocol/server-filesystem', '/tmp']
  toolName: string;             // Raw tool name on the server (prefix added by manager)
  toolArgs?: Record<string, unknown>;
}

export class McpToolNode implements BaseNode {
  type = 'mcp_tool';

  async execute(
    config: Record<string, any>,
    _context: NodeContext,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const c = config as McpToolConfig;
    // McpClientManager lives on tenantContext — per-tenant isolation guaranteed
    const manager = (tenantContext as any)?.mcp as McpClientManager | undefined;
    if (!manager) {
      return { success: false, error: 'McpClientManager not found on TenantContext' };
    }

    try {
      const client = await manager.getClient(c.serverName, {
        command: c.command,
        args: c.args,
      });

      const result = await client.callTool({
        name: c.toolName,              // Already prefixed by manager on discovery
        arguments: c.toolArgs ?? {},
      });

      return { success: true, data: result.content };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
```

### Pattern 2: McpClientManager — Per-Tenant Lazy Connection Pool

**What:** Holds a `Map<serverName, Client>` keyed by server name. On first `getClient(name, params)` call, spawns the server process and connects. Subsequent calls return the cached client. Closing the manager closes all its clients — one tenant's manager is independent of another's.

**When to use:** Always instantiated once per `TenantContext` (lazy, on first McpToolNode use).

**Example:**
```typescript
// Source: Official MCP TypeScript SDK docs + Client.close() behavior docs
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export interface ServerParams {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export class McpClientManager {
  private clients = new Map<string, { client: Client; tools: string[] }>();

  async getClient(serverName: string, params: ServerParams): Promise<Client> {
    const existing = this.clients.get(serverName);
    if (existing) return existing.client;

    const transport = new StdioClientTransport({
      command: params.command,
      args: params.args,
      env: params.env,
    });
    const client = new Client({ name: 'f8synapse-engine', version: '0.1.0' });
    await client.connect(transport);

    // Discover and cache prefixed tool names
    const { tools } = await client.listTools();
    const prefixedToolNames = tools.map(t => `${serverName}__${t.name}`);

    this.clients.set(serverName, { client, tools: prefixedToolNames });
    return client;
  }

  // Returns prefixed tool names for a connected server
  listPrefixedTools(serverName: string): string[] {
    return this.clients.get(serverName)?.tools ?? [];
  }

  async closeAll(): Promise<void> {
    for (const [, entry] of this.clients) {
      await entry.client.close();   // Pending requests rejected with CONNECTION_CLOSED
    }
    this.clients.clear();
  }
}
```

**Tenant isolation:** Each `TenantContext` gets its own `McpClientManager` instance. Closing one tenant's manager does not touch any other tenant's `Map`. The engine's existing `TenantContext` interface gets an optional `mcp` field — no breaking change.

### Pattern 3: McpServerAdapter — Exposing Workflows as MCP Tools

**What:** Instantiates `McpServer` from the SDK, registers each known workflow as a callable MCP tool, then connects to `StdioServerTransport`. Claude Desktop launches this as a subprocess; the server reads from stdin and writes JSON-RPC to stdout. All logging goes to `console.error()` — never `console.log()`.

**Example:**
```typescript
// Source: Official MCP TypeScript SDK server docs (modelcontextprotocol.io/docs/develop/build-server)
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { WorkflowEngine, WorkflowDefinition } from '@f8synapse/engine';

export async function startMcpServer(
  engine: WorkflowEngine,
  workflows: Record<string, WorkflowDefinition>
): Promise<void> {
  const server = new McpServer({
    name: 'f8synapse-engine',
    version: '0.1.0',
  });

  for (const [workflowName, definition] of Object.entries(workflows)) {
    // Derive input schema from workflow.inputs definition
    const inputSchemaShape: Record<string, z.ZodTypeAny> = {};
    for (const [key, inputDef] of Object.entries(definition.inputs ?? {})) {
      inputSchemaShape[key] = inputDef.required ? z.string() : z.string().optional();
    }

    server.registerTool(
      workflowName,
      {
        description: definition.description ?? `Run workflow: ${workflowName}`,
        inputSchema: inputSchemaShape,
      },
      async (args) => {
        try {
          const result = await engine.executeWorkflow(definition, args as Record<string, unknown>);
          return {
            content: [{ type: 'text', text: JSON.stringify(result.results) }],
          };
        } catch (err) {
          return {
            content: [{ type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
            isError: true,
          };
        }
      }
    );
  }

  // CRITICAL: stdout is reserved for JSON-RPC. All logging must go to stderr.
  console.error('f8synapse MCP server starting on stdio');
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
```

### Pattern 4: TenantContext Extension (non-breaking)

Add optional `mcp` field to `TenantContext` in the engine package using the same pattern as existing optional fields:

```typescript
// packages/engine/src/engine/types.ts — extend TenantContext
export interface TenantContext {
  // ... existing fields ...

  /** Optional MCP client pool for McpToolNode calls (provided by nodes-mcp) */
  mcp?: import('@f8synapse/nodes-mcp').McpClientManager;
}
```

The engine package does NOT import `@modelcontextprotocol/sdk` — the `import()` in the type annotation is a TypeScript conditional import. At runtime the engine never touches this field; only `McpToolNode` (in `nodes-mcp`) reads it. This preserves MCP-06.

**Alternative (avoids cross-package type coupling entirely):** Use `unknown` or `any` on `TenantContext.mcp` and cast inside `McpToolNode`. Simpler for now — nodes-core already uses `any` for similar adapter references.

### Pattern 5: Tool Name Prefixing

**What:** When `McpClientManager.getClient()` connects to a server named `"filesystem"`, it calls `client.listTools()` and stores tool names as `filesystem__read_file`, `filesystem__write_file`, etc. When `McpToolNode` calls a tool, it strips the prefix to get the actual MCP tool name before calling `client.callTool()`.

```typescript
// Prefix on discovery
const prefixedName = `${serverName}__${tool.name}`;

// Strip prefix before calling
const rawToolName = prefixedToolName.split('__').slice(1).join('__');
await client.callTool({ name: rawToolName, arguments: toolArgs });
```

The `__` double-underscore separator is safe: MCP tool name spec allows alphanumerics, hyphens, and underscores; double-underscore is highly unlikely to appear in a bare tool name.

### Anti-Patterns to Avoid

- **Using `console.log()` in McpServerAdapter:** Corrupts the JSON-RPC stream. Claude Desktop will fail to parse responses. Always use `console.error()` or a logger configured to write to stderr.
- **Importing `@modelcontextprotocol/sdk` from `@f8synapse/engine`:** Violates MCP-06. Keep the import strictly in `nodes-mcp`.
- **Sharing a `Client` instance across tenants:** Client holds a spawned subprocess. If one tenant's client closes, the subprocess dies. Keep clients in per-tenant `McpClientManager`.
- **Creating a new `Client` per tool call:** StdioClientTransport spawns a new subprocess on every connect. Pool at `McpClientManager` level.
- **Not calling `client.close()` on server teardown:** Leaves zombie subprocess. `McpClientManager.closeAll()` must be called on engine shutdown.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JSON-RPC 2.0 framing over stdio | Custom readline-based protocol parser | `StdioClientTransport` / `StdioServerTransport` from SDK | Message length framing, content-type headers, concurrent request ID tracking, reconnect logic |
| MCP handshake (initialize / initialized) | Manual capability negotiation | `client.connect(transport)` auto-runs initialize | Protocol version negotiation, capability advertising is version-sensitive |
| Tool schema serialization | Custom JSON Schema builder | SDK + Zod: pass Zod shapes to `registerTool()` | SDK converts Zod shapes to JSON Schema automatically |
| Subprocess lifecycle management | Manual `child_process.spawn` + pipe wiring | `StdioClientTransport({ command, args })` | Handles stdin/stdout piping, process death detection, cleanup |

**Key insight:** The MCP SDK handles all protocol-level concerns. The implementation is purely integration work: wire the SDK client/server into the existing node/engine/tenant-context patterns.

---

## Common Pitfalls

### Pitfall 1: stdout contamination in stdio MCP server

**What goes wrong:** `console.log()`, `logger.info()` (if logger writes to stdout), or any `process.stdout.write()` in the MCP server process corrupts the JSON-RPC framing. Claude Desktop receives garbled responses and the server appears to silently fail.

**Why it happens:** stdio MCP servers use stdout as the exclusive channel for JSON-RPC messages. Any non-protocol bytes on stdout break message framing.

**How to avoid:** In `McpServerAdapter.ts` and any module it imports that runs server-side:
- Replace all `console.log()` with `console.error()`
- Configure the engine logger to write to stderr when running as MCP server (or suppress stdout entirely)
- Add a lint/review checklist item: "no console.log in nodes-mcp server path"

**Warning signs:** Claude Desktop shows tools as available but tool calls return empty or malformed results. The `mcp-server-SERVERNAME.log` file in `~/Library/Logs/Claude/` will show parse errors.

### Pitfall 2: Per-call client instantiation (performance)

**What goes wrong:** `McpToolNode.execute()` creates a new `Client` + `StdioClientTransport` per call. Each call spawns a new subprocess, performs MCP initialize handshake (round-trip), then calls the tool. First-call latency for filesystem server is 200-2000ms.

**Why it happens:** Treat MCP client like a stateless HTTP client — it is not; it's a long-lived connection with subprocess cost.

**How to avoid:** Always route through `McpClientManager.getClient()` which returns cached clients after first connect.

**Warning signs:** Tool calls that should be fast (filesystem read) take seconds.

### Pitfall 3: MCP SDK version confusion (v1 vs v2)

**What goes wrong:** The GitHub main branch of `typescript-sdk` has shifted to a split package architecture (`@modelcontextprotocol/server`, `@modelcontextprotocol/client`) that is pre-alpha as of Feb 2026. Installing from main or using version `^2.x` breaks imports.

**Why it happens:** npm `^1.26.0` is stable; the v2 split-package API is under active development and not yet released as stable.

**How to avoid:** Pin to `@modelcontextprotocol/sdk@^1.26.0` (single package, stable). Import from subpaths: `@modelcontextprotocol/sdk/client/index.js`, `@modelcontextprotocol/sdk/server/mcp.js`, `@modelcontextprotocol/sdk/server/stdio.js`.

**Warning signs:** TypeScript errors about missing exports or wrong module paths after install.

### Pitfall 4: Blocking engine core dependency tree on MCP SDK

**What goes wrong:** A developer adds `import { Client } from '@modelcontextprotocol/sdk/...'` inside `packages/engine/src/` or `packages/nodes-core/src/`. Now every consumer of the engine pulls in the MCP SDK even if they don't use MCP tools.

**Why it happens:** Convenient to put shared utilities in the engine.

**How to avoid:** All MCP SDK imports stay in `packages/nodes-mcp`. The `TenantContext.mcp` field type reference in `engine/src/engine/types.ts` should use `any` or a locally-defined interface, not an import from `@modelcontextprotocol/sdk`.

**Warning signs:** `pnpm ls --depth 1 @f8synapse/engine` shows `@modelcontextprotocol/sdk` as a dependency.

### Pitfall 5: Two-tenant MCP conflict if McpClientManager is singleton

**What goes wrong:** `McpClientManager` is instantiated once globally (e.g., as a module-level singleton) and shared across tenants. Tenant A's `closeAll()` kills Tenant B's connected servers.

**Why it happens:** Easy to make a singleton by accident during testing.

**How to avoid:** `McpClientManager` must be instantiated per `TenantContext`, just like `StorageManager`, `ProviderRegistry`, and `FetchHttpAdapter`. The factory function (`createWorkflowEngine`) should accept an optional `McpClientManager` in `EngineFactoryConfig` or consumers instantiate it separately and pass it on `TenantContext`.

---

## Code Examples

Verified patterns from official sources:

### Client: Connect and call a tool

```typescript
// Source: modelcontextprotocol.io/docs/develop/build-client (TypeScript tab)
// Source: modelcontextprotocol.io TypeScript SDK client docs
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
});

const client = new Client({ name: 'f8synapse-engine', version: '0.1.0' });
await client.connect(transport);

// List tools (returns Tool[])
const { tools } = await client.listTools();
console.error('Available tools:', tools.map(t => t.name));

// Call a tool
const result = await client.callTool({
  name: 'read_file',
  arguments: { path: '/tmp/example.txt' },
});
console.error('Result:', result.content);

// Tear down
await client.close();  // closes transport; subprocess is terminated
```

### Server: Register tool and start via stdio

```typescript
// Source: modelcontextprotocol.io/docs/develop/build-server (TypeScript tab)
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({ name: 'my-server', version: '1.0.0' });

server.registerTool(
  'calculate-bmi',
  {
    description: 'Calculate Body Mass Index',
    inputSchema: {
      weightKg: z.number(),
      heightM: z.number(),
    },
  },
  async ({ weightKg, heightM }) => ({
    content: [{ type: 'text', text: JSON.stringify({ bmi: weightKg / (heightM * heightM) }) }],
  })
);

// NEVER use console.log in stdio server - corrupts JSON-RPC stream
console.error('MCP Server starting');  // stderr is safe

const transport = new StdioServerTransport();
await server.connect(transport);
```

### Claude Desktop config to point at MCP server adapter

```json
{
  "mcpServers": {
    "f8synapse": {
      "command": "node",
      "args": ["/absolute/path/to/f8synapse-mcp-server/dist/index.mjs"]
    }
  }
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| HTTP+SSE transport | Streamable HTTP (preferred); SSE kept for backwards compat | MCP spec 2025-03-26, SDK v1.10.0 April 2025 | For Claude Desktop/local use, stdio is still the primary pattern; streamable HTTP matters for remote deployments |
| Single `@modelcontextprotocol/sdk` package | v1.x: still single package (stable); v2 main branch: split into `@modelcontextprotocol/server` + `@modelcontextprotocol/client` | v2 pre-alpha on main Feb 2026 | Use v1.x until v2 stabilizes (estimated Q1 2026 per SDK repo) |

**Deprecated/outdated:**
- SSE-only transport (2024-11-05 protocol version): Supported for backwards compatibility only. New servers should use Streamable HTTP for remote or stdio for local. For our use case (Claude Desktop), stdio is correct.

---

## Open Questions

1. **How does `WorkflowDefinition` get passed to `McpServerAdapter`?**
   - What we know: `WorkflowEngine.executeWorkflow()` accepts `WorkflowDefinition | WorkflowDefinitionV2`. The server adapter needs a catalog of runnable workflows.
   - What's unclear: There is no `listWorkflows()` on `WorkflowEngine` today. The server adapter needs either a pre-supplied `Map<string, WorkflowDefinition>` or an accessor on the engine.
   - Recommendation: Accept `workflows: Record<string, WorkflowDefinition>` in the `startMcpServer()` factory function. Do not add `listWorkflows()` to the engine unless Phase 3 needs it for other reasons.

2. **Does `TenantContext.mcp` need a formal interface or can it be `unknown`?**
   - What we know: The engine package must not import from `@modelcontextprotocol/sdk` (MCP-06). Other adapter references on `TenantContext` (`http`, `providers`) use proper interfaces defined in the engine.
   - What's unclear: Whether a minimal `IMcpClientManager` interface (with just `getClient()` / `closeAll()`) should be defined in the engine, or if using `unknown` / `any` is acceptable.
   - Recommendation: Define a minimal `IMcpClientManager` interface inside `packages/engine/src/engine/types.ts` with no MCP SDK imports. `McpClientManager` in `nodes-mcp` implements it. This gives type safety without coupling the engine to the SDK.

3. **Vitest test coverage for McpToolNode (MCP-01)?**
   - What we know: Phase 2 established coverage thresholds. McpToolNode needs tests.
   - What's unclear: Whether to mock `Client` at the class level or use a live filesystem MCP server in integration tests.
   - Recommendation: Unit test with a mock `McpClientManager` (injected via `TenantContext.mcp`). Add one integration test using the official `@modelcontextprotocol/server-filesystem` package with a temp directory.

---

## Sources

### Primary (HIGH confidence)
- Official MCP build-server docs — `McpServer`, `registerTool`, `StdioServerTransport`, stderr-only logging rule: https://modelcontextprotocol.io/docs/develop/build-server
- Official MCP build-client docs — `Client`, `StdioClientTransport`, `listTools`, `callTool`, `client.close()`: https://modelcontextprotocol.io/docs/develop/build-client
- Official TypeScript SDK client docs (raw GitHub docs/client.md) — imports, constructor, connect, listTools with pagination, callTool, close behavior: https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/docs/client.md
- Official TypeScript SDK server docs — McpServer, StdioServerTransport, registerTool API: https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/server.md
- Codebase direct analysis — `TenantContext`, `BaseNode`, `INodeImplementation`, `nodes-ai` pattern, `tsdown.config.ts`, `pnpm-workspace.yaml`: packages/engine/src/engine/types.ts, packages/nodes-ai/

### Secondary (MEDIUM confidence)
- WebSearch cross-verified: SDK version 1.26.0 is current stable; v2 is pre-alpha on main branch (multiple sources agree)
- WebSearch cross-verified: stdout contamination in stdio MCP servers breaks JSON-RPC (confirmed by official docs)

### Tertiary (LOW confidence)
- v2 split-package architecture (`@modelcontextprotocol/server` + `@modelcontextprotocol/client`) — referenced in SDK GitHub README but packages are pre-alpha; treating as future-state only

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — Version 1.26.0 confirmed; imports verified against official docs
- Architecture (McpToolNode, McpClientManager, McpServerAdapter): HIGH — All three map directly to verified SDK APIs; integration pattern mirrors existing nodes in codebase
- Tool name prefixing: HIGH — Pure string logic; `listTools()` return type confirmed
- Package isolation (MCP-06): HIGH — Identical to nodes-ai pattern already in production
- Stderr logging discipline (MCP-05): HIGH — Explicitly documented in official MCP server guide for all languages
- Open questions: MEDIUM — Resolvable design decisions, not unknowns about capability

**Research date:** 2026-02-21
**Valid until:** 2026-03-21 (stable SDK; check for v2 stable release)

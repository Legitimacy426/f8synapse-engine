# Phase 6: Security + Reliability Gap Closure - Research

**Researched:** 2026-02-22
**Domain:** Security enforcement wiring (SSRF propagation, subprocess allowlisting, rate limit enforcement)
**Confidence:** HIGH — all changes are wiring existing, already-tested components into callers that currently bypass them. No new libraries required.

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| REL-05 | Rate limiting enforced on TenantContext (fields exist but nothing enforces them) | `RateLimitManager.checkLimit(tenantId, maxPerMinute)` is fully implemented; `TenantContext.rateLimits.aiRequestsPerMinute` is defined; `WorkflowEngine.getRateLimitManager()` is exposed; AI nodes receive `tenantContext` — the wiring call is missing from `LlmNode`, `AgentNode`, and `AiCompletionNode` |
| SEC-04 | HttpRequestNode validates URLs against SSRF protection utilities from security.ts | `validateURL()` and `SSRFError` are exported from `@f8synapse/engine`; `HttpRequestNode` is the reference pattern; `A2AClientManager.getClient(baseUrl)` does not call `validateURL()` before passing `baseUrl` to the A2A SDK; `McpClientManager.getClient(serverName, params)` spawns subprocesses without validating `params.command` against an allowlist |
| A2A-03 | A2AAgentNode delegates workflow steps to remote A2A-compatible agents | A2AAgentNode and A2AClientManager exist and work; the gap is purely a security gap: no SSRF check before `createFromUrl(baseUrl)` |

</phase_requirements>

---

## Summary

Phase 6 is a pure wiring phase — no new algorithms, no new libraries, and no architectural changes. All three gaps were identified by the v1.0 audit and are categorized as integration failures: functionality exists in one place but is not called from another.

The work divides into three independent tasks:

1. **A2AClientManager SSRF guard** — call `validateURL(baseUrl)` before `createFromUrl(baseUrl)`. The `validateURL` function from `packages/engine/src/utils/security.ts` is already exported from `@f8synapse/engine`. The fix is 4-6 lines: import, call, catch `SSRFError`, throw a descriptive error. The `HttpRequestNode` in `packages/nodes-core` is the exact reference implementation.

2. **McpClientManager subprocess allowlist** — validate `params.command` against a configurable allowlist before spawning a subprocess. The MCP client manager currently accepts arbitrary `command`/`args` pairs and passes them directly to `StdioClientTransport`. The allowlist is straightforward: a `Set<string>` of permitted commands that is either injected at construction or configured as a static default.

3. **AI node rate limit enforcement** — add a `checkLimit` call at the top of `execute()` in `LlmNode`, `AgentNode`, and `AiCompletionNode`. Each node already receives `tenantContext`. The access path is `tenantContext.engine?.getRateLimitManager()`. If `engine` is not set (standalone node without engine context), rate limiting is skipped gracefully. If `rateLimits.aiRequestsPerMinute` is set and exceeded, return a rate-limit error `NodeResult` before any provider call.

**Primary recommendation:** Implement in three focused plans — one per gap — each with a single source change and a corresponding test file update.

---

## Standard Stack

### Core (already present — no new dependencies)

| Component | Package | Purpose | Status |
|-----------|---------|---------|--------|
| `validateURL` | `@f8synapse/engine` (security.ts) | SSRF validation for outbound URLs | Exported, tested, used by HttpRequestNode |
| `SSRFError` | `@f8synapse/engine` (security.ts) | Typed error for blocked URLs | Exported, tested |
| `RateLimitManager` | `@f8synapse/engine` (engine/RateLimitManager.ts) | Sliding-window rate counter | Exported via `engine.getRateLimitManager()`, unit-tested |
| `TenantContext.rateLimits.aiRequestsPerMinute` | `@f8synapse/engine` (engine/types.ts) | Per-tenant AI rate config | Field exists, never read by AI nodes |
| `TenantContext.engine` | `@f8synapse/engine` (engine/types.ts) | Optional reference to owning WorkflowEngine | Field exists, allows nodes to reach `getRateLimitManager()` |

### Supporting (no new installs needed)

| Component | Purpose | Why Not Hand-Roll |
|-----------|---------|-------------------|
| Vitest | Test runner (already present per-package) | All existing test files use it |
| `vi.mock` / `vi.hoisted` | Mock A2A SDK, MCP SDK | Established pattern from phases 03–04 |

**Installation:** No new packages. All dependencies are already present.

---

## Architecture Patterns

### Pattern 1: SSRF Guard in A2AClientManager

**What:** Call `validateURL(baseUrl)` at the top of `getClient(baseUrl)`, before the cache check or SDK call. Throw on blocked URLs.

**When to use:** Any outbound HTTP fetch where the URL originates from user-supplied config (workflow node parameters).

**Reference implementation** (`HttpRequestNode.ts` lines 58-83):
```typescript
// Source: packages/nodes-core/src/nodes/data/HttpRequestNode.ts
import { validateURL, SSRFError } from '@f8synapse/engine';

try {
  validateURL(url, { allowedDomains });
} catch (ssrfError) {
  if (ssrfError instanceof SSRFError) {
    logger.warn('SSRF protection blocked request', {
      hostname,
      code: ssrfError.code,
      tenantId: tenantContext?.tenantId,
    });
    return { success: false, error: ssrfError.message };
  }
  throw ssrfError;
}
```

**Adapted for A2AClientManager** — the manager is not a node (no `NodeResult`), so it throws rather than returning an error result:
```typescript
// packages/nodes-a2a/src/A2AClientManager.ts
import { validateURL, SSRFError } from '@f8synapse/engine';

async getClient(baseUrl: string): Promise<unknown> {
  // SSRF guard — validate before any network access, including cache lookup
  // (URL validation is cheap; blocking before cache check avoids subtle bypass
  //  if a malicious URL was cached from a previous call context)
  try {
    validateURL(baseUrl);
  } catch (err) {
    if (err instanceof SSRFError) {
      throw new Error(`A2A agent URL blocked by SSRF protection: ${err.message}`);
    }
    throw err;
  }

  const existing = this.cache.get(baseUrl);
  if (existing !== undefined) return existing;

  const client = await this.factory.createFromUrl(baseUrl);
  this.cache.set(baseUrl, client);
  return client;
}
```

**Design decision:** Validate before cache check (not after). A URL cached from a previous legitimate context could be reused with a now-blocked policy. Validating first is simpler and fully consistent — the same URL passes or fails unconditionally.

### Pattern 2: McpClientManager Subprocess Command Allowlist

**What:** Accept an optional `allowedCommands: Set<string>` at construction. In `getClient()`, before calling `new StdioClientTransport()`, check that `params.command` is in the allowlist. If no allowlist is set, all commands are permitted (backward-compatible default).

**When to use:** Any node or manager that spawns child processes from user-supplied configuration.

**Why `Set<string>` at construction, not per-call:** The MCP server config (command, args) comes from the workflow definition — tenant-defined. The allowlist policy is an operator/platform concern (which executables are safe to spawn). Injecting the allowlist at construction separates concerns cleanly and mirrors the ISecretsAdapter constructor-injection pattern from Phase 1.

```typescript
// packages/nodes-mcp/src/McpClientManager.ts
export class McpClientManager implements IMcpClientManager {
  private clients = new Map<string, { client: Client; tools: string[] }>();
  private readonly allowedCommands: Set<string> | null;

  /**
   * @param allowedCommands - Optional allowlist of permitted executable names.
   *   If provided, getClient() throws when params.command is not in the set.
   *   If null/undefined, all commands are permitted (open policy).
   */
  constructor(allowedCommands?: string[]) {
    this.allowedCommands = allowedCommands ? new Set(allowedCommands) : null;
  }

  async getClient(serverName: string, params: ServerParams): Promise<Client> {
    const existing = this.clients.get(serverName);
    if (existing) return existing.client;

    // Allowlist check — validate before any subprocess spawn
    if (this.allowedCommands !== null && !this.allowedCommands.has(params.command)) {
      throw new Error(
        `MCP server command not in allowlist: "${params.command}". ` +
        `Permitted commands: ${[...this.allowedCommands].join(', ')}`
      );
    }

    const transport = new StdioClientTransport({ ... });
    // ...
  }
}
```

**Backward compatibility:** Constructing `new McpClientManager()` (no args) preserves existing behavior — `allowedCommands` is `null`, all commands pass. Existing tests and examples do not break.

### Pattern 3: Rate Limit Enforcement in AI Nodes

**What:** At the top of `execute()` in each AI node, check `tenantContext.rateLimits?.aiRequestsPerMinute` and, if set, call `tenantContext.engine?.getRateLimitManager().checkLimit(tenantId, maxPerMinute)`. If it returns `false`, return an error `NodeResult` immediately without making a provider call.

**When to use:** Any node that makes provider API calls (AI requests consume quota).

**Access pattern:** The `TenantContext` already has `engine?: WorkflowEngine`. This is the established way for nodes to reach engine-level managers. No interface changes needed.

```typescript
// Pattern for all three AI nodes (LlmNode, AgentNode, AiCompletionNode)
// Add as FIRST check in execute(), before validation and before provider calls.

async execute(
  config: Record<string, any>,
  context: NodeContext,
  tenantContext?: TenantContext
): Promise<NodeResult> {
  // Rate limit enforcement — check before any provider call
  const maxPerMinute = tenantContext?.rateLimits?.aiRequestsPerMinute;
  if (maxPerMinute != null && isFinite(maxPerMinute)) {
    const rateLimitManager = tenantContext!.engine?.getRateLimitManager();
    if (rateLimitManager) {
      const allowed = rateLimitManager.checkLimit(tenantContext!.tenantId, maxPerMinute);
      if (!allowed) {
        return {
          success: false,
          error: `Rate limit exceeded: max ${maxPerMinute} AI requests per minute for tenant ${tenantContext!.tenantId}`,
        };
      }
    }
  }

  // ... rest of existing execute() logic unchanged
}
```

**Three nodes, same snippet:** `LlmNode`, `AgentNode`, and `AiCompletionNode` all follow the same pattern. The `AiCompletionNode` uses `tenantContext.providers` (provider adapter pattern) rather than direct LangChain calls, but the rate limit gate is identical and sits before the provider call.

**Why `isFinite` guard:** Matches the `maxConcurrentExecutions` pattern established in Phase 5 (`WorkflowEngine.ts` line 227). If `aiRequestsPerMinute` is `Infinity` or `NaN`, skip enforcement.

### Anti-Patterns to Avoid

- **Validate after cache check in A2AClientManager** — the cache could return a client for a URL that would now fail validation, creating a bypass window.
- **Allowlist in `getClient()` parameters rather than constructor** — mixes policy (allowed commands) with mechanics (spawn transport). Constructor injection separates these correctly.
- **Calling `validateURL()` from within `A2AAgentNode` (the calling node) instead of `A2AClientManager`** — the manager is the correct enforcement point; callers should not need to know about SSRF.
- **Changing `IMcpClientManager` interface** — the `allowedCommands` constructor argument does not change the interface; the interface stays clean.
- **Rate limit check after secrets resolution** — secrets fetch is lightweight but the rate limit check is synchronous and effectively free. Check rate limit first to avoid any unnecessary I/O when limit is exceeded.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| SSRF IP range matching | Custom regex patterns | `validateURL()` from security.ts | Already covers RFC 1918, RFC 6598 CGN, link-local (169.254/16), IPv6 loopback — tested |
| Sliding window rate counter | New Map-based counter | `RateLimitManager.checkLimit()` | Already implemented, unit-tested with time-mock |
| Subprocess allowlist data structure | Custom class | `new Set(allowedCommands)` | O(1) lookup, built-in to JS/TS |

**Key insight:** All enforcement primitives exist and are tested. This phase is exclusively about calling them from the right places.

---

## Common Pitfalls

### Pitfall 1: Validate URL Only on Cache Miss in A2AClientManager
**What goes wrong:** Placing `validateURL()` inside the `if (existing === undefined)` branch means a cached client for a previously-allowed URL bypasses the SSRF check on subsequent calls. An attacker could poison the cache in one context and exploit it in another.
**Why it happens:** Natural tendency to minimize work (skip validation for cache hits).
**How to avoid:** Validate before the cache check. The guard is synchronous and fast — there is no meaningful performance cost.
**Warning signs:** Test that passes `validateURL()` after `this.cache.get()` call.

### Pitfall 2: Breaking McpClientManager Tests With Constructor Arg
**What goes wrong:** Adding a required constructor parameter breaks the zero-arg constructor call in all existing tests.
**Why it happens:** Constructor signature change without backward-compat default.
**How to avoid:** Parameter must be optional (`allowedCommands?: string[]`). Existing tests construct `new McpClientManager()` — this must continue to work.
**Warning signs:** Any test that calls `new McpClientManager()` fails with "Expected 1 argument".

### Pitfall 3: Rate Limit Missing When `tenantContext.engine` Is Null
**What goes wrong:** Nodes are sometimes instantiated and tested without a full engine context. If the code does `tenantContext!.engine!.getRateLimitManager()` (double non-null assertion), tests without an engine crash.
**Why it happens:** Incorrectly assuming `engine` is always set.
**How to avoid:** Optional chaining: `tenantContext.engine?.getRateLimitManager()`. If `engine` is absent, skip rate limit check silently. Document this in the JSDoc.
**Warning signs:** Existing unit tests that pass `tenantContext: { tenantId: 'test', rateLimits: { aiRequestsPerMinute: 10 } }` without an `engine` field suddenly throw.

### Pitfall 4: AiCompletionNode Different Context Shape
**What goes wrong:** `AiCompletionNode` requires `tenantContext.providers` (not `secretsAdapter` like `LlmNode`/`AgentNode`). If rate limit check is inserted after the providers check, it runs only when providers exist.
**Why it happens:** Each AI node has slightly different validation guards at the top.
**How to avoid:** Insert rate limit check as the very first thing, before any other guard. This is consistent with the fail-fast principle.
**Warning signs:** Rate limit not applied to `AiCompletionNode` when `providers` is undefined.

### Pitfall 5: McpClientManager `allowedCommands` Is `Set` Not `Array`
**What goes wrong:** Logging or serializing `allowedCommands` with spread `[...this.allowedCommands]` fails if `allowedCommands` is `null`.
**Why it happens:** Null vs. empty set confusion.
**How to avoid:** The `null` value means "no allowlist configured" (all commands permitted). The empty set `new Set([])` means "nothing permitted". Use `null` as the "open policy" sentinel, not empty set.
**Warning signs:** Test with no allowlist throws when logging the error message.

---

## Code Examples

### A2AClientManager with SSRF guard (complete method)
```typescript
// Source: packages/nodes-a2a/src/A2AClientManager.ts
import { validateURL, SSRFError } from '@f8synapse/engine';

async getClient(baseUrl: string): Promise<unknown> {
  // SSRF guard — blocks private IPs, localhost, metadata endpoints
  try {
    validateURL(baseUrl);
  } catch (err) {
    if (err instanceof SSRFError) {
      throw new Error(`A2A agent URL blocked by SSRF protection: ${err.message}`);
    }
    throw err;
  }

  const existing = this.cache.get(baseUrl);
  if (existing !== undefined) return existing;

  const client = await this.factory.createFromUrl(baseUrl);
  this.cache.set(baseUrl, client);
  return client;
}
```

### McpClientManager with allowlist (constructor + guard only)
```typescript
// Source: packages/nodes-mcp/src/McpClientManager.ts
export class McpClientManager implements IMcpClientManager {
  private clients = new Map<string, { client: Client; tools: string[] }>();
  private readonly allowedCommands: Set<string> | null;

  constructor(allowedCommands?: string[]) {
    this.allowedCommands = allowedCommands != null ? new Set(allowedCommands) : null;
  }

  async getClient(serverName: string, params: ServerParams): Promise<Client> {
    const existing = this.clients.get(serverName);
    if (existing) return existing.client;

    // Allowlist gate — validate before subprocess spawn
    if (this.allowedCommands !== null && !this.allowedCommands.has(params.command)) {
      throw new Error(
        `MCP server command not in allowlist: "${params.command}". ` +
        `Permitted: ${[...this.allowedCommands].join(', ')}`
      );
    }

    const transport = new StdioClientTransport({
      command: params.command,
      args: params.args,
      env: params.env,
    });
    // ... rest unchanged
  }
}
```

### Rate limit gate in AI nodes (insert at top of execute())
```typescript
// Apply identically to: LlmNode, AgentNode, AiCompletionNode

const maxPerMinute = tenantContext?.rateLimits?.aiRequestsPerMinute;
if (maxPerMinute != null && isFinite(maxPerMinute)) {
  const rlm = tenantContext!.engine?.getRateLimitManager();
  if (rlm && !rlm.checkLimit(tenantContext!.tenantId, maxPerMinute)) {
    return {
      success: false,
      error: `Rate limit exceeded: max ${maxPerMinute} AI requests per minute for tenant ${tenantContext!.tenantId}`,
    };
  }
}
```

### Test: A2AClientManager rejects private IPs
```typescript
// packages/nodes-a2a/src/__tests__/A2AClientManager.test.ts
it('getClient throws for private IP address (SSRF protection)', async () => {
  const manager = new A2AClientManager();
  await expect(manager.getClient('http://169.254.169.254/agent')).rejects.toThrow(
    /SSRF protection/
  );
});

it('getClient throws for RFC 1918 private IP', async () => {
  const manager = new A2AClientManager();
  await expect(manager.getClient('http://10.0.0.1/agent')).rejects.toThrow(
    /SSRF protection/
  );
});
```

### Test: McpClientManager rejects non-allowlisted command
```typescript
// packages/nodes-mcp/src/__tests__/McpClientManager.test.ts
it('getClient throws when command not in allowlist', async () => {
  const manager = new McpClientManager(['npx', 'node']);
  await expect(
    manager.getClient('fs', { command: 'bash', args: ['-c', 'rm -rf /'] })
  ).rejects.toThrow(/not in allowlist/);
});

it('getClient succeeds when command is in allowlist', async () => {
  const manager = new McpClientManager(['npx']);
  await manager.getClient('fs', { command: 'npx', args: ['-y', '@mcp/server-fs'] });
  // expect no throw
});

it('getClient allows any command when no allowlist configured', async () => {
  const manager = new McpClientManager(); // backward-compat: no restriction
  await manager.getClient('fs', { command: 'bash', args: [] });
});
```

### Test: LlmNode returns error when rate limit exceeded
```typescript
// packages/nodes-ai/src/__tests__/LlmNode.rate-limit.test.ts
it('returns rate limit error when limit exceeded', async () => {
  const mockRlm = { checkLimit: vi.fn().mockReturnValue(false) };
  const tenantContext = {
    tenantId: 'tenant-1',
    rateLimits: { aiRequestsPerMinute: 5 },
    engine: { getRateLimitManager: () => mockRlm },
  };

  const node = new LlmNode();
  const result = await node.execute(
    { provider: 'openai', message: 'hello', model: 'gpt-4o-mini' },
    mockContext,
    tenantContext as any,
  );

  expect(result.success).toBe(false);
  expect(result.error).toMatch(/Rate limit exceeded/);
  expect(mockRlm.checkLimit).toHaveBeenCalledWith('tenant-1', 5);
});
```

---

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| Rate limit config exists but is not enforced | Add `checkLimit()` call at node entry | Enforcement closes REL-05 |
| A2AClientManager fetches Agent Card with no URL validation | Add `validateURL()` before `createFromUrl()` | Closes A2A SSRF gap |
| McpClientManager spawns any process from config | Add optional `allowedCommands` Set | Closes SEC-04 MCP gap |

**No deprecated patterns in this phase.** All additions are additive wiring to existing code.

---

## Open Questions

1. **McpClientManager allowlist: null (open) vs. deny-all by default**
   - What we know: Current behavior is open (any command). The allowlist is operator-configured.
   - What's unclear: Should the default be open (backward-compatible) or deny-all (secure by default)?
   - Recommendation: Default to open (`null` = no allowlist). The phase description says "validates against allowlist" — implying it is opt-in. Existing users would break if we switch to deny-all by default. Document clearly that for production use, operators should set an allowlist.

2. **Rate limit error message granularity**
   - What we know: The error must convey "rate limit exceeded" with enough context for the caller to know which tenant and limit triggered it.
   - What's unclear: Should the error include the tenant ID in the message (leaks tenant info in logs)?
   - Recommendation: Include tenantId in the error message — it matches the existing pattern in `LlmNode` where `tenantId` is logged at info/warn level throughout.

3. **SSRF validation position: before or after existing cache check in A2AClientManager**
   - What we know: See Pitfall 1 above.
   - Recommendation: Before the cache check. This is the unambiguously secure choice.

---

## Sources

### Primary (HIGH confidence)

- Source code — `packages/engine/src/utils/security.ts` — `validateURL()`, `SSRFError` fully implemented, exported from `@f8synapse/engine`
- Source code — `packages/engine/src/engine/RateLimitManager.ts` — `checkLimit(tenantId, maxPerMinute): boolean` fully implemented
- Source code — `packages/engine/src/engine/WorkflowEngine.ts` — `getRateLimitManager()` getter exposed; `TenantContext.engine` reference field present
- Source code — `packages/engine/src/engine/types.ts` — `TenantContext.rateLimits.aiRequestsPerMinute` defined; `TenantContext.engine` typed
- Source code — `packages/nodes-core/src/nodes/data/HttpRequestNode.ts` — reference SSRF pattern for before/after URL validation
- Source code — `packages/nodes-a2a/src/A2AClientManager.ts` — current implementation lacking `validateURL` call
- Source code — `packages/nodes-mcp/src/McpClientManager.ts` — current implementation lacking allowlist
- Source code — `packages/nodes-ai/src/nodes/ai/LlmNode.ts` — current implementation lacking rate limit check
- Source code — `packages/nodes-ai/src/nodes/ai/AgentNode.ts` — current implementation lacking rate limit check
- Source code — `packages/nodes-ai/src/nodes/ai/AiCompletionNode.ts` — current implementation lacking rate limit check
- Audit — `.planning/v1.0-MILESTONE-AUDIT.md` — exact gap descriptions with evidence strings

### Secondary (MEDIUM confidence)

- Prior phase decisions in `.planning/STATE.md` — constructor-injection pattern, `isFinite` guard for limits, `vi.hoisted()` for constructor mocks

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all components are already in the codebase, already tested, already exported
- Architecture: HIGH — patterns derived directly from existing HttpRequestNode (SSRF), WorkflowEngine (rate limit with `isFinite`), and ISecretsAdapter (constructor injection)
- Pitfalls: HIGH — derived from actual code inspection of the three target files and prior phase test patterns

**Research date:** 2026-02-22
**Valid until:** 2026-03-22 (stable — no external library changes)

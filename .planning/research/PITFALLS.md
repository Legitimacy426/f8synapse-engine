# Pitfalls Research

**Domain:** TypeScript AI workflow engine — production hardening, MCP/A2A integration, npm publish
**Researched:** 2026-02-21
**Confidence:** HIGH (codebase-verified issues) / MEDIUM (ecosystem patterns from multiple sources)

---

## Critical Pitfalls

### Pitfall 1: `new Function()` RCE in AgentNode Tool Implementations

**What goes wrong:**
`AgentNode.prepareTools()` currently executes user-supplied tool `implementation` strings via `new Function('input', 'context', toolConfig.implementation)`. This is Remote Code Execution with full Node.js host access — no sandbox, no restriction. A workflow author who controls the `implementation` field can read the filesystem, exfiltrate environment variables, or spawn child processes.

**Why it happens:**
Dynamic function generation from strings is tempting for flexibility ("users can define custom tool logic inline"). The pattern works in controlled demos but is catastrophically unsafe when the engine is embedded in a multi-tenant SaaS — any tenant can exploit it to reach other tenants' data or the host system.

**How to avoid:**
Replace `new Function()` with `isolated-vm` (already a dependency in `nodes-core`). The tool implementation string must run inside an Isolate with explicit data passing — never direct context access. The `CodeNode` already uses `isolated-vm`; apply the same pattern to `AgentNode`. If custom tool implementations are needed at all, evaluate whether MCP tool nodes (calling external processes) are a better boundary.

**Warning signs:**
- Any `new Function(` or `eval(` call in production code
- Tool configs that accept `implementation` strings from user-controlled sources
- Missing `isolated-vm` in `nodes-ai` dependencies (it currently only lives in `nodes-core`)

**Phase to address:** Security Hardening phase — before any npm publish. This is a pre-publish blocker, not an enhancement.

---

### Pitfall 2: DAG Parallel Execution Mutates Shared State Without Synchronization

**What goes wrong:**
`ExecutionOrchestrator.executeDAG()` launches multiple nodes concurrently via `Promise.all()` but they all write to the same `execution.results` and `execution.variables` objects. Two nodes that complete at the same time will race on `updateExecutionVariables()` — the `last_result` key is especially dangerous as it gets overwritten by whichever Promise resolves last. The `execution.currentNode` mutation is similarly unguarded.

**Why it happens:**
JavaScript's single-threaded event loop masks this in sequential code. When `Promise.all` runs truly concurrent I/O-bound work (AI API calls, HTTP requests), interleaving is real. The code looks correct because it's `async/await` — not threads — but concurrent async mutations without atomic guards are still race conditions.

**How to avoid:**
For `execution.results`: keying writes by `nodeId` is safe (different keys). The dangerous shared field is `execution.variables.last_result` — remove this global accumulator from the parallel path; nodes in parallel branches should write to keyed variables only. For `execution.status` mutations, use a single writer (the orchestrator loop) and never let node handlers write status directly. If a proper mutex is needed, `async-mutex` is a lightweight option.

**Warning signs:**
- Non-deterministic test failures in parallel workflow tests
- `last_result` containing data from the "wrong" node
- Checkpoint state captured mid-mutation containing partial data
- Status going from `running` → `completed` then back to `running`

**Phase to address:** Parallel Execution implementation phase. Do not ship `executeDAG()` as the default path until this is resolved.

---

### Pitfall 3: `resumeFromCheckpoint` Unconditionally Sets Status to `completed`

**What goes wrong:**
`WorkflowEngine.resumeFromCheckpoint()` (line 620) hard-codes `resumedExecution.status = 'completed'` regardless of what actually happened during the resumed execution. If the resumed run encounters node errors, it still reports `completed`. The `completed_with_errors` status path from the main `executeWorkflow` flow is absent here. Callers inspecting status to determine success will get false positives.

**Why it happens:**
The resume path was implemented as a simplified copy of the main execution path without porting the error-detection logic. This is a common failure mode: branch code that diverges from the main path and accumulates drift.

**How to avoid:**
Extract the final status determination logic into a shared private method and call it from both the main execution path and the resume path. Write an integration test that resumes from a checkpoint where a subsequent node fails, then asserts the final status is `completed_with_errors` or `failed`, not `completed`.

**Warning signs:**
- No test coverage for the `resumeFromCheckpoint` path
- `execution.nodeErrors` populated but `execution.status === 'completed'`
- Users reporting that resumed workflows "succeeded" but produced no output

**Phase to address:** Security/reliability hardening phase, alongside checkpoint implementation cleanup.

---

### Pitfall 4: EnvSecretsAdapter Shares Global Secrets Across All Tenants

**What goes wrong:**
`EnvSecretsAdapter.getSecret()` falls back to unprefixed `process.env[key]` when no tenant-prefixed variable is found. In a multi-tenant deployment, `OPENAI_API_KEY` (without a tenant prefix) is visible to every tenant. Tenant A can call an AI node and consume Tenant B's API quota — or access secrets that were only intended for the system operator.

**Why it happens:**
Env-based secrets are convenient for single-tenant setups and developer machines. The fallback to global env is meant to simplify configuration. In multi-tenant context this becomes a cross-tenant secret leak — architecturally quiet, economically damaging, and potentially an authorization bypass.

**How to avoid:**
Remove the global fallback from `EnvSecretsAdapter` entirely, or make it an explicit opt-in with a constructor flag (`allowGlobalFallback: false` as default). Document clearly that `EnvSecretsAdapter` is single-tenant only. For multi-tenant deployments, use `ConvexSecretsAdapter` or `InMemorySecretsAdapter` with per-tenant initialization. Add a runtime assertion that warns if `EnvSecretsAdapter` is used with a non-system `tenantId`.

**Warning signs:**
- Same API key showing up in billing reports for multiple tenants
- `listSecrets()` returning all process.env keys to every tenant
- EnvSecretsAdapter used in a multi-tenant deployment without per-tenant prefixes for all secrets

**Phase to address:** Security Hardening — tenant isolation is a pre-publish requirement.

---

### Pitfall 5: `Math.random()` UUIDs Are Not Cryptographically Safe

**What goes wrong:**
`generateUUID()` in `packages/engine/src/utils/uuid.ts` uses `Math.random()`. The output is predictable if an attacker can observe enough UUIDs (execution IDs, workflow IDs, checkpoint IDs). In a multi-tenant SaaS, execution IDs that appear in URLs or API responses can be guessed, allowing one tenant to probe another tenant's executions.

**Why it happens:**
The pattern `'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ...)` with `Math.random()` is the most widely copy-pasted UUID v4 implementation on the internet. It produces correctly formatted UUIDs but with weak entropy.

**How to avoid:**
Replace with `crypto.randomUUID()` — available in Node.js v14.17+ and in the browser. This is a one-line fix with zero dependencies. Node.js v22 (the project's target) has it unconditionally available. Also remove the `isValidUUID` regex — it accepts Math.random-generated UUIDs as valid, which is technically correct but obscures the security property you actually care about.

**Warning signs:**
- UUID collisions in high-volume tests (extremely rare with Math.random but possible)
- Execution IDs being guessable in API responses
- Security audit flagging `Math.random()` in ID generation

**Phase to address:** Security Hardening — fix before any npm publish.

---

### Pitfall 6: MCP Server STDIO Transport Contaminated by `console.log`

**What goes wrong:**
When implementing the MCP Server (exposing f8synapse workflows as MCP tools), any `console.log()` or unguarded logger output to `stdout` will corrupt the JSON-RPC message stream. MCP STDIO transport uses `stdout` exclusively for protocol messages delimited by newlines. A single debug log line breaks the entire connection — the MCP client receives malformed JSON and fails silently or with cryptic parse errors.

**Why it happens:**
The engine's existing `logger` utility likely writes to stdout. When MCP Server is implemented as a new package, developers will wire in the existing logger without realizing the STDIO contract. This is the single most commonly reported MCP implementation mistake per the official documentation and community reports.

**How to avoid:**
The MCP Server package must redirect all logging to `stderr` — `console.error()` not `console.log()`. Configure the logger transport at MCP Server init time. Never use `console.log` anywhere in the server package. Add a test that starts the MCP server in STDIO mode, sends a valid JSON-RPC request, and asserts the response parses as valid JSON (any stdout contamination will cause this to fail).

**Warning signs:**
- MCP client reports "Unexpected token" or "Invalid JSON" errors
- The Claude Desktop or other MCP host shows the server as "failed to connect"
- Adding a debug `console.log` makes everything break

**Phase to address:** MCP Integration phase — establish the STDIO rule as a package-level constraint from day one.

---

### Pitfall 7: LangChain/Pinecone as Required Dependencies Bloat All Consumers

**What goes wrong:**
`@f8synapse/nodes-ai` lists `@langchain/anthropic`, `@langchain/openai`, `@langchain/google-genai`, `@langchain/core`, `@pinecone-database/pinecone`, and `openai` as hard `dependencies`. Every consumer who installs `@f8synapse/nodes-ai` downloads all of these regardless of which providers they use. LangChain packages carry significant transitive dependency weight. A developer using only Anthropic gets forced to install the OpenAI SDK, Google Genai SDK, and Pinecone client.

**Why it happens:**
Bundling all providers in one package is convenient for development but harmful for published libraries. LangChain's package structure makes partial imports difficult without explicit tree-shaking, and not all bundlers eliminate dead code from `dependencies` (as opposed to `devDependencies`).

**How to avoid:**
Split `nodes-ai` into provider-specific packages (`@f8synapse/nodes-ai-openai`, `@f8synapse/nodes-ai-anthropic`, etc.) OR move all provider SDKs to `peerDependencies` with clear installation instructions. The simpler short-term fix: move provider packages to `peerDependencies` and throw a helpful error at runtime if the required one isn't installed. MCP integration makes this more important — MCP tools replace direct provider calls for many use cases.

**Warning signs:**
- `npm install @f8synapse/nodes-ai` takes >30 seconds
- Consumer bundle includes openai SDK when no OpenAI nodes are used
- `publint` warnings about bundled dependencies that should be peers

**Phase to address:** Adapter Extraction phase, alongside ioredis cleanup from `nodes-core`.

---

### Pitfall 8: A2A Agent Card Spoofing and Unsigned Capability Claims

**What goes wrong:**
A2A v0.3+ supports Agent Card signing but does not enforce it. When implementing A2A support, f8synapse workflows that expose themselves as agents can have their capabilities spoofed by any process serving a forged Agent Card at the same endpoint. An attacker can claim your agent supports capabilities it doesn't, or intercept A2A requests intended for your agent by serving a fraudulent card.

**Why it happens:**
A2A is a new protocol (Google-sponsored, open spec). Early implementations skip signing because it's optional and the tooling is immature. The attack surface isn't obvious until you model an adversarial multi-agent system.

**How to avoid:**
Implement Agent Card signing from the start using the A2A JS SDK's signing utilities. Verify agent cards before sending sensitive task data. Scope OAuth tokens tightly — avoid long-lived tokens in A2A flows. The A2A spec permits multiple concurrent streams without mandating termination; implement explicit stream timeouts to prevent token abuse.

**Warning signs:**
- Agent cards served without a signature field
- No validation of received agent cards before task dispatch
- OAuth tokens with `*` or broad scopes in A2A flows

**Phase to address:** A2A Implementation phase — build card signing into the initial implementation, not as a follow-up.

---

## Moderate Pitfalls

### Pitfall 9: Dependency Cache in `ExecutionOrchestrator` Uses JSON.stringify Key with Node Config

**What goes wrong:**
`buildDependencyMap()` caches results using `JSON.stringify(Object.keys(workflow.nodes).sort())` as the key. Two workflows with identical node IDs but different node configurations will share the same cache entry and get the wrong dependency map. Workflows that are dynamically modified (a valid use case for AI-generated workflows) will serve stale dependency maps from cache.

**Why it happens:**
The cache key only considers node IDs, not node configurations or the `next` pointers that determine the actual dependency graph. This is a correctness bug that becomes visible when nodes share names across different workflow versions.

**How to avoid:**
Include node configurations in the cache key, or better, key the cache by workflow ID + version rather than node names. Alternatively, remove the in-memory cache entirely — dependency map construction is O(n) in nodes and not expensive enough to justify correctness risk.

**Prevention:** Add an integration test with two structurally different workflows that share node ID names and verify they get distinct dependency maps.

---

### Pitfall 10: `pnpm workspace:*` Protocol Must Be Replaced Before Publishing

**What goes wrong:**
Packages use `"@f8synapse/engine": "workspace:*"` in their `dependencies`. pnpm resolves this at development time from the local workspace. When packages are published to npm, consumers installing them get a literal `workspace:*` in the dependency field — which npm/yarn cannot resolve, causing install failures for all consumers.

**Why it happens:**
pnpm handles `workspace:*` replacement automatically during `pnpm publish`, but only if you use `pnpm publish` — not if you use `npm publish` or if the CI pipeline bypasses pnpm. Turborepo's `turbo publish` doesn't always respect this either. Known Turborepo issue: catalog versions resolved to workspace packages can fail to build in the correct order.

**How to avoid:**
Always publish via `pnpm publish` from the workspace root or individual package directories. Use `publint` (already in devDependencies) to catch this — it flags unresolved `workspace:*` references. Consider Changesets for coordinated multi-package version management before the first release. Verify with `pnpm pack --dry-run` that the tarball contains real version numbers.

**Phase to address:** First npm Publish phase — run `pnpm pack` on every package and inspect `package.json` in the tarball before publishing.

---

### Pitfall 11: Zod v4 Dual-Import Creates Peer Dependency Conflicts

**What goes wrong:**
`@f8synapse/engine` and `@f8synapse/nodes-ai` both depend on `zod: "^4.3.5"`. The MCP TypeScript SDK also requires `zod` as a peer dependency and internally imports from `zod/v4`. If a consumer has `zod` v3 installed (extremely common — Zod v3 has 50M+ weekly downloads), the `zod/v4` import path inside MCP SDK and f8synapse will fail with module resolution errors, not a clean version mismatch error.

**Why it happens:**
Zod v4 ships as a new major version inside the v3 package via a `/v4` subpath. The MCP SDK documentation notes it maintains backwards compatibility with Zod v3.25+, but this depends on the subpath being resolved correctly by the consumer's bundler/runtime. Consumers with strict package deduplication (common in monorepos) can end up with ambiguous resolution.

**How to avoid:**
Declare `zod` as a `peerDependency` in all published packages with a range that covers both v3 and v4 where possible, or clearly require v4+ in peerDependencies. Document this as a consumer requirement in the README. Test the published packages against both Zod v3.25+ and Zod v4 in CI.

**Phase to address:** First npm Publish phase — test installation in a fresh project before publishing.

---

### Pitfall 12: `ParallelNode` Returns a Stub That Signals But Does Nothing

**What goes wrong:**
`ParallelNode.execute()` returns `metadata: { parallel: true, branches: ... }` but the execution orchestrator does not currently read this metadata to actually execute branches. The node type is registered, workflows can use it, but parallel branches silently never execute. This is a silent no-op failure — no error, no warning, just missing results.

**Why it happens:**
The node was scaffolded with the intention of adding orchestrator support later. The orchestrator's `executeNode` method doesn't have a handler for the `parallel` metadata signal. The gap between "stub exists" and "feature works" is invisible from the API surface.

**How to avoid:**
Either implement the orchestrator support as part of the same work item, or explicitly remove `ParallelNode` from the public registry and throw a `NotImplementedError` until it works. Never ship a registered node type that silently does nothing — it erodes user trust and generates confusing bug reports.

**Warning signs:**
- Workflows using `parallel` node type return success with no branch results
- No test asserting that parallel branches actually executed
- `executeWorkflow` with `parallel` node takes the same time as sequential

**Phase to address:** Parallel Execution phase — implement real orchestrator support alongside the node implementation.

---

### Pitfall 13: MCP Tool Schema Overlap Causes Wrong Tool Selection

**What goes wrong:**
When implementing `MCPToolNode` (exposing external MCP tools as workflow nodes), the schema descriptions and names of tools from different MCP servers can overlap. If two MCP servers both provide a `search` tool or similar generic names, the LLM calling tools will pick the wrong one or alternate unpredictably. This manifests as correct-looking tool calls that produce wrong outputs.

**Why it happens:**
MCP servers are designed to be used individually or with careful namespace management. Aggregating multiple MCP servers into a single workflow node registry creates naming collisions that the underlying LLM handles poorly — it will pick based on description similarity, not namespace.

**How to avoid:**
Prefix tool names with the MCP server name when registering them in the workflow engine: `{serverName}__{toolName}`. Enforce uniqueness at registration time. Expose the server namespace in the node schema description. When implementing the MCP Tool Node, make the server-tool mapping explicit in the node configuration rather than relying on name lookup at runtime.

**Phase to address:** MCP Integration phase — tool naming strategy is a design decision, not a fixable bug after the fact.

---

### Pitfall 14: `ioredis` Required at Install Time for All `nodes-core` Users

**What goes wrong:**
`@f8synapse/nodes-core` has `ioredis` as a hard `dependency`. Only `QueuePublishNode` and `QueueConsumeNode` use it. Every consumer — including those who never use queue nodes — installs `ioredis`, a Redis client library with native bindings on some platforms. This adds ~500KB+ to bundle size and can cause build failures in environments where native addons aren't supported (e.g., some serverless platforms, certain Docker configs).

**Why it happens:**
It's easier to put everything in `dependencies` during development. The consequence only becomes visible when downstream consumers report unexpected Redis connection attempts or build failures.

**How to avoid:**
Move `ioredis` to `optionalDependencies` alongside `isolated-vm`, and use dynamic import with a helpful error: `const { default: Redis } = await import('ioredis').catch(() => { throw new Error('QueueNode requires ioredis: npm install ioredis') })`. This is the same pattern already used in `RedisExecutionStore`.

**Phase to address:** Adapter Extraction phase (same work item as separating Redis/SQLite/File stores from the engine).

---

### Pitfall 15: ObservabilityManager Wired but Disconnected — Silent Metrics Gap

**What goes wrong:**
`ObservabilityManager` exists with metrics, tracing, and health check infrastructure but is not wired into the execution path. Consumers who configure observability and expect execution metrics to flow to their telemetry stack (Prometheus, DataDog, OpenTelemetry) will get nothing. When they file bugs about missing metrics, the root cause is architectural — not a configuration error.

**Why it happens:**
Observability infrastructure is often built as a separate concern then integrated "later." The hooks architecture (`ExecutionHooks`) provides the integration point but nobody called it yet.

**How to avoid:**
Wire ObservabilityManager into `createOrchestratorWithHooks()` in the same work item as security hardening. An unwired observability system is worse than no system — it gives a false impression of completeness. Document which metrics are emitted (node execution duration, success/failure rates, retry counts) explicitly so users can write dashboards without guessing.

**Phase to address:** Security/Reliability Hardening phase — treat disconnected observability as a reliability gap, not a future enhancement.

---

## Minor Pitfalls

### Pitfall 16: Hardcoded `NEXT_PUBLIC_APP_URL` Leaks Internal Branding

**What goes wrong:**
`AgentNode` and the OpenRouter fallback code hardcode `'https://nextjs-engine.vercel.app'` as the `HTTP-Referer` header sent to OpenRouter. This is internal development infrastructure bleeding into production code that will be published on npm. Every consumer who uses AgentNode will identify their traffic to OpenRouter as originating from an internal development URL — confusing for billing, rate limiting, and debugging.

**How to avoid:**
Remove the hardcoded fallback. Make the OpenRouter `HTTP-Referer` and `X-Title` configurable via `TenantContext` or engine configuration. Default to the consumer's package name if no override is provided.

**Phase to address:** Security Hardening (alongside AgentNode RCE fix — same file).

---

### Pitfall 17: Pre-1.0 API Instability Without Clear Signals to Consumers

**What goes wrong:**
Publishing at `0.1.0` signals that breaking changes can happen at any time. But if users adopt the package before `1.0.0` and breaking changes arrive in `0.2.0`, they face migration pain with no tooling support (no codemod, no deprecation warnings). The engine's `any`-typed public API makes breaking changes invisible until runtime.

**Why it happens:**
Pre-1.0 is treated as "anything goes." But in the npm ecosystem, packages get depended on from day one regardless of version. The `any` types in the public API eliminate the TypeScript compiler as an early warning system for breaking changes.

**How to avoid:**
Before publishing: (1) eliminate `any` from all public interfaces — typed APIs catch breaking changes in consumers at compile time. (2) Use a `CHANGELOG.md` from release one. (3) Publish a clear policy: "0.x.y where x is a breaking change." (4) Never remove a public export without a deprecation period, even pre-1.0, if you want early adopters to trust the project.

**Phase to address:** Documentation & First Publish phase.

---

### Pitfall 18: A2A Prompt Injection via Task Input

**What goes wrong:**
A2A tasks carry freeform text (`message.parts`) that gets passed to LLMs. Malicious task senders can craft input that overrides agent instructions — prompt injection into the A2A task input. Since A2A agents may coordinate across trust boundaries (external agents sending tasks to your engine), input from external agents cannot be trusted as safe.

**How to avoid:**
Validate and sanitize A2A task input before passing to LLM nodes. Apply the same input validation as you would to user-submitted web forms. Consider a structural approach: require task inputs to conform to a Zod schema defined in the AgentCard rather than accepting freeform text. Never pass raw A2A task content directly into a system prompt.

**Phase to address:** A2A Implementation phase — build input validation into the task handler from the start.

---

### Pitfall 19: Circular Dependency Detection Missing from WorkflowValidator

**What goes wrong:**
`WorkflowValidator` exists but circular dependency detection for node graphs is noted as incomplete in the project requirements. A workflow with a cycle (`A → B → C → A`) will enter an infinite recursion in the sequential executor (stack overflow) or an infinite loop in the DAG executor. Neither fails gracefully with a useful error.

**How to avoid:**
Implement topological sort (Kahn's algorithm) in `WorkflowValidator.validate()` before any execution. Reject workflows with cycles at validation time with a clear error listing the cycle. This is a prerequisite for both the sequential and parallel execution paths to be trustworthy.

**Phase to address:** WorkflowValidator completion phase — validation must precede execution in the call stack.

---

### Pitfall 20: Dual ESM/CJS Type Definitions May Conflict for Consumers

**What goes wrong:**
TypeScript 5.0+ requires separate `.d.mts` and `.d.cts` files for dual ESM/CJS packages. The project uses `tsdown` which handles this correctly. However, if a consumer's TypeScript config uses `"moduleResolution": "node"` (legacy), it will pick up the `.d.cts` types regardless of whether they're running ESM. If `.d.mts` and `.d.cts` diverge (e.g., different re-export patterns), consumers get inconsistent type checking.

**How to avoid:**
Run `publint` (already in `devDependencies`) as part of CI on every package before publish. Test against TypeScript consumers with both `"moduleResolution": "bundler"` and `"moduleResolution": "node16"` in CI. The `tsdown` dual-emit should be correct, but verify with an actual test consumer rather than relying on build tool promises.

**Phase to address:** First npm Publish phase — run `publint` in CI.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| `any` types in public API | Faster iteration, skip schema design | Breaks don't surface at compile time in consumers; no IDE autocomplete | Never — fix before first publish |
| All AI providers as hard dependencies in `nodes-ai` | Simple install, no docs needed | Every consumer installs all provider SDKs; huge bundle cost | Never for published library |
| `workspace:*` without version pinning between internal packages | Always uses latest local code | Consumers of individual packages get `workspace:*` in their node_modules | Acceptable during development only |
| No ESLint | Faster initial development | `any` proliferates; code quality inconsistency; no automated security linting | Acceptable pre-alpha only |
| Sequential-only execution in initial release | Simpler implementation, easier to reason about | Performance ceiling; workflow authors can't express true parallelism | Acceptable for 0.1.0 if documented |
| Single `nodes-core` package with all node types | Simple registry, one install | Every consumer gets queue nodes + ioredis even if unused | Acceptable pre-publish, not after |

---

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| MCP STDIO Server | Using `console.log()` for debug output | All logging goes to `stderr` only; `stdout` is for protocol messages exclusively |
| MCP Tool Node | Registering tools from multiple servers without namespacing | Prefix all tool names: `{serverName}__{toolName}` |
| A2A Agent Card | Serving unsigned agent cards claiming broad capabilities | Sign cards, scope capabilities to what's actually implemented |
| OpenRouter fallback | Using hardcoded `HTTP-Referer` from development URL | Make `HTTP-Referer` configurable in engine/tenant config |
| Convex persistence | Forgetting Convex is async with no built-in transactions | Use optimistic writes + conflict detection; don't assume atomic updates |
| isolated-vm | Passing complex objects by reference into Isolate | All data crossing Isolate boundary must be serializable; pass JSON, not objects |
| pnpm publish | Using `npm publish` instead of `pnpm publish` | Always `pnpm publish` to ensure `workspace:*` replacement |

---

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Dependency map cache keyed by node names only | Different workflows get identical (wrong) dependency maps | Key cache by workflow ID + version hash | Any time two workflows share node names |
| All AI providers initialized at startup | Cold start time proportional to number of providers | Lazy-initialize provider clients on first use | >3 providers configured simultaneously |
| Checkpoint after every node (default: enabled) | Convex write amplification for long workflows | Make checkpoint interval configurable; skip for in-memory runs | Workflows with >20 nodes |
| Recursive `executeNode` for sequential chains | Stack overflow on workflows with >500 sequential nodes | Convert to iterative loop with explicit stack | Linear workflows with >~500 nodes |
| `execution.variables` grows unbounded | Memory growth proportional to total workflow output | Implement a `maxVariableSize` limit; prune `_result` keys after node completes | High-throughput multi-node workflows |

---

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| `new Function()` for tool implementations | Full RCE on host — reads files, env vars, spawns processes | Replace with `isolated-vm` Isolate; treat tool code as untrusted |
| `Math.random()` for execution/workflow IDs | Predictable IDs allow cross-tenant execution enumeration | `crypto.randomUUID()` — one-line fix, Node v22 built-in |
| `EnvSecretsAdapter` global env fallback | Tenant A reads Tenant B's API keys | Remove fallback or make it explicit opt-in; default to strict isolation |
| Unvalidated A2A task input to LLMs | Prompt injection from malicious peer agents | Zod schema validation on all task inputs before LLM routing |
| MCP tool with excessive permissions | MCP tool grants write access, LLM uses it to delete data | Principle of least privilege: MCP tool scopes should be read-only where possible |
| Unsigned A2A Agent Cards | Agent impersonation, capability spoofing | Implement card signing from initial A2A release |
| `process.env` readable inside `isolated-vm` | Secrets in env vars accessible from user code | Ensure Isolate is initialized without environment variable access |

---

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| `ParallelNode` silently no-ops | Users write workflows expecting parallel execution, get sequential results with no error | Either implement it or throw `NotImplementedError` with a message pointing to the roadmap |
| Missing optional adapter errors are cryptic | `Cannot read property 'getSecret' of undefined` instead of "install @f8synapse/adapter-convex" | Check for missing adapters at engine construction time; throw descriptive error |
| Unresolved variables silently pass as `{{varName}}` strings | Node receives literal template syntax instead of data; produces garbage output | Log a warning (already done); also validate all `{{}}` refs against known variables at workflow validation time |
| 6% test coverage in published package | Consumers discover bugs in production; distrust the package | 80% coverage gate before first publish; publish coverage badge in README |
| No changelog from first release | Early adopters can't tell what changed between 0.1.0 and 0.2.0 | Commit to CHANGELOG.md at first publish; automate with Changesets |

---

## "Looks Done But Isn't" Checklist

- [ ] **ParallelNode:** Node is registered and returns success — verify parallel branches actually execute by checking `execution.results` contains all branch node results
- [ ] **ObservabilityManager:** Infrastructure exists — verify metrics actually flow to configured sinks by adding a test that reads emitted metrics
- [ ] **WorkflowValidator:** Class exists — verify circular dependency detection works by testing a cyclic workflow and asserting it is rejected, not executed
- [ ] **Rate Limiting:** Fields exist on `TenantContext` — verify limits are enforced by running >N executions per minute and asserting the (N+1)th is rejected
- [ ] **Checkpoint/Resume:** Checkpoint creation succeeds — verify resume produces correct final status for workflows that partially fail after resume
- [ ] **MCP Server:** Tools are exposed — verify the server accepts real MCP protocol messages (not just unit-tested method calls) using the MCP inspector tool
- [ ] **A2A Agent Card:** Card is served — verify a real A2A client (using `a2a-js` SDK) can discover and call your agent end-to-end
- [ ] **publint Clean:** Build passes — verify `publint` passes with zero warnings on the published tarball, not just the source

---

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| RCE via `new Function()` discovered post-publish | HIGH | Yank affected version immediately; publish patch; notify users via GitHub Security Advisory |
| Cross-tenant secret leak discovered | HIGH | Audit all tenant executions for unauthorized API usage; rotate all exposed keys; patch EnvSecretsAdapter |
| Math.random UUID collision causes data corruption | MEDIUM | Add collision detection to `saveExecution`; migrate to `crypto.randomUUID()` in patch release |
| `workspace:*` escapes into published tarball | MEDIUM | Yank version; fix pnpm publish pipeline; republish; notify affected users |
| DAG race condition causes execution corruption | MEDIUM | Disable parallel execution path; fall back to sequential; fix atomic state mutation |
| MCP Server stdout contamination in production | LOW | Deploy config change to redirect logs to stderr; no code change required |

---

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| AgentNode RCE via `new Function()` | Security Hardening | Security test: attempt to read `process.env` from tool implementation; assert it fails |
| DAG race condition on shared state | Parallel Execution | Concurrent stress test: 50 parallel nodes writing to shared variables; assert no corruption |
| `resumeFromCheckpoint` wrong status | Security Hardening | Integration test: resume workflow where post-resume node fails; assert `completed_with_errors` |
| EnvSecretsAdapter cross-tenant leak | Security Hardening | Multi-tenant test: Tenant A cannot read Tenant B's secrets via unprefixed env var |
| Math.random UUIDs | Security Hardening | Audit: grep codebase for `Math.random`; assert zero results after fix |
| MCP stdout contamination | MCP Integration | MCP Inspector test: server accepts requests and responses parse as valid JSON |
| LangChain bundled as hard dep | Adapter Extraction | `publint` check + `npm pack` tarball size before and after; measure delta |
| A2A Agent Card spoofing | A2A Implementation | Test: unverified agent card rejected; signed card accepted |
| ioredis in nodes-core | Adapter Extraction | Fresh install of nodes-core without ioredis; queue nodes fail with helpful error |
| ObservabilityManager disconnected | Security Hardening | Integration test: execute workflow; assert metrics emitted to configured sink |
| ParallelNode silent no-op | Parallel Execution | Test: workflow with parallel node; assert all branch results present in execution |
| workspace:* in publish | First npm Publish | `pnpm pack --dry-run`; inspect package.json in tarball for real version numbers |
| Zod peer dependency conflicts | First npm Publish | Install `@f8synapse/engine` in fresh project with Zod v3.25; assert no module resolution errors |

---

## Sources

- MCP implementation pitfalls: [Implementing MCP: Tips, Tricks and Pitfalls — Nearform](https://nearform.com/digital-community/implementing-model-context-protocol-mcp-tips-tricks-and-pitfalls/)
- MCP STDIO transport specification: [MCP Transports — modelcontextprotocol.io](https://modelcontextprotocol.io/specification/2025-03-26/basic/transports)
- A2A security analysis: [A Security Engineer's Guide to the A2A Protocol — Semgrep](https://semgrep.dev/blog/2025/a-security-engineers-guide-to-the-a2a-protocol/)
- A2A TypeScript implementation guide: [A2A Protocol Development Guide (TypeScript)](https://a2aprotocol.ai/blog/a2a-typescript-guide)
- isolated-vm as vm2 alternative: [Critical Sandbox Escape in vm2 — Endor Labs](https://www.endorlabs.com/learn/cve-2026-22709-critical-sandbox-escape-in-vm2-enables-arbitrary-code-execution)
- Dual ESM/CJS publishing pitfalls: [TypeScript in 2025 with ESM and CJS — Liran Tal](https://lirantal.com/blog/typescript-in-2025-with-esm-and-cjs-npm-publishing)
- TypeScript semver and type versioning: [Semantic Versioning for TypeScript Types — semver-ts.org](https://www.semver-ts.org/)
- Zod v4 breaking changes: [Zod v4 Migration Guide](https://zod.dev/v4/changelog) and [Lessons Upgrading to Zod v4 — Viget](https://www.viget.com/articles/lessons-learned-upgrading-a-large-typescript-application-from-zod-3-to-4)
- pnpm/Turborepo workspace version issues: [turbo build doesn't build pnpm catalog workspace packages — GitHub issue](https://github.com/vercel/turborepo/issues/10785)
- Multi-tenant leakage patterns: [Multi-Tenant Leakage: When RLS Fails — Medium](https://medium.com/@instatunnel/multi-tenant-leakage-when-row-level-security-fails-in-saas-da25f40c788c)
- publint validation rules: [publint.dev/rules](https://publint.dev/rules)
- Workflow engine reliability patterns: [Reliable Workflow Engine in TypeScript — DBOS](https://www.dbos.dev/blog/reliable-workflow-engine-typescript-sfnode)
- Codebase-verified issues: direct code review of `/packages/engine/src/`, `/packages/nodes-ai/src/`, `/packages/nodes-core/src/`

---
*Pitfalls research for: TypeScript AI workflow engine — production hardening, MCP/A2A integration, npm publish*
*Researched: 2026-02-21*

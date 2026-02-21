# Architecture Research

**Domain:** TypeScript AI Workflow Engine — Subsequent Milestone (MCP, A2A, Parallel Sync, Observability)
**Researched:** 2026-02-21
**Confidence:** HIGH (existing codebase direct inspection) / MEDIUM (MCP/A2A protocol integration patterns)

---

## Current Architecture State

Before describing additions, the existing system must be clearly mapped. All component boundaries below are verified from source inspection.

### Existing System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          Consumer Application                            │
│  (Next.js / Express / Fastify / Convex / any Node.js runtime)           │
├─────────────────────────────────────────────────────────────────────────┤
│                         @f8synapse/sdk                                   │
│   (thin re-export + type-safe factory wrapper)                           │
├───────────────────────────────┬─────────────────────────────────────────┤
│        @f8synapse/engine       │      @f8synapse/nodes-core              │
│                               │      @f8synapse/nodes-ai                 │
│  WorkflowEngine               │                                          │
│    ├─ ExecutionOrchestrator   │  Node Plugin Package                     │
│    ├─ NodeRegistry            │    ├─ LlmNode, AiCompletionNode          │
│    ├─ WorkflowValidator       │    ├─ AgentNode, LangChainNode           │
│    ├─ StorageManager          │    ├─ HttpRequestNode, CodeNode          │
│    ├─ ProviderRegistry        │    ├─ ParallelNode (STUB — broken)       │
│    ├─ CircuitBreakerRegistry  │    ├─ ConditionalNode, SwitchNode        │
│    ├─ ErrorHandler            │    ├─ LoopNode, SubworkflowNode          │
│    ├─ ObservabilityManager    │    └─ SetNode, LogNode, etc.             │
│    │   (BUILT — NOT WIRED)   │                                          │
│    └─ TenantContext           │                                          │
│        ├─ secretsAdapter      │                                          │
│        ├─ providers           │                                          │
│        ├─ http                │                                          │
│        ├─ storage             │                                          │
│        └─ eventBus (optional) │                                          │
├───────────────────────────────┴──────────────┬──────────────────────────┤
│  @f8synapse/adapter-memory                    │  @f8synapse/adapter-     │
│  @f8synapse/adapter-convex                    │  convex (external pkg)   │
│  (+ engine-internal: Redis, SQLite, File)     │                          │
└───────────────────────────────────────────────┴──────────────────────────┘
```

### Component Responsibilities (Existing)

| Component | Responsibility | Communicates With |
|-----------|---------------|-------------------|
| `WorkflowEngine` | Public API surface; owns execution lifecycle, checkpointing, persistence hooks | ExecutionOrchestrator, StorageManager, TenantContext |
| `ExecutionOrchestrator` | Sequential + DAG parallel execution; node dispatch; resilience wrapper | NodeRegistry, CircuitBreakerRegistry, ErrorHandler |
| `NodeRegistry` | Plugin pattern — maps string type keys to INodeImplementation | All node packages; WorkflowEngine via factory |
| `StorageManager` | Adapter pattern — routes to Memory/File/Redis/SQLite/Convex stores | IExecutionStore implementations |
| `ProviderRegistry` | AI provider multiplexer with FallbackAwareProvider | AnthropicAdapter, OpenAIAdapter, GeminiAdapter, OpenRouterAdapter |
| `TenantContext` | Per-tenant dependency bag — secrets, providers, storage, http, eventBus | All components that need tenant-scoped resources |
| `ObservabilityManager` | Metrics (MetricsCollector), tracing (TracingManager), health (HealthMonitor) | StorageManager (health checks) — NOT wired to engine |
| `CircuitBreakerRegistry` | Per-service circuit breaker state; shared across orchestrator instances | ExecutionOrchestrator |
| `ErrorHandler` | Error categorization, retry decisions, recovery suggestions | ExecutionOrchestrator |
| `WorkflowValidator` | Structural validation of WorkflowDefinition | WorkflowEngine (pre-execution) |
| `IEventBus` (interface) | Fire-and-forget event pub/sub; optional on TenantContext | WorkflowEngine publishes execution.completed/failed |

### Known Structural Problems

1. **DAG race condition:** `executeDAG()` dispatches nodes with `Promise.all()` but all concurrent nodes write to the same `execution.variables` and `execution.results` objects without locking. Last-write wins nondeterministically.

2. **ParallelNode is a stub:** Returns metadata signaling "I am parallel" but the Orchestrator never reads that metadata. The node does nothing useful.

3. **ObservabilityManager not wired:** The class is built with full metrics, tracing, and health capabilities but is never instantiated in `factory.ts` or connected to `WorkflowEngine`'s execution hooks.

4. **TenantContext.engine circular reference:** The `engine` field on TenantContext (for subworkflows) creates a potential circular dependency at construction time.

---

## New Architecture: What Gets Added

### System Overview with New Components

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          Consumer Application                             │
├──────────────────────────────────────────────────────────────────────────┤
│                            @f8synapse/sdk                                 │
├──────────┬───────────────────────────────────┬───────────────────────────┤
│          │       @f8synapse/engine            │  @f8synapse/nodes-core    │
│          │                                   │  @f8synapse/nodes-ai      │
│  NEW     │  WorkflowEngine                   │  @f8synapse/nodes-mcp     │
│          │    ├─ ExecutionOrchestrator (fixed)│    (new package)          │
│  MCP     │    ├─ NodeRegistry                │    ├─ McpToolNode          │
│  Layer   │    ├─ WorkflowValidator           │    └─ McpResourceNode      │
│          │    ├─ StorageManager              │                            │
│  A2A     │    ├─ ProviderRegistry            │                            │
│  Layer   │    ├─ CircuitBreakerRegistry      │                            │
│          │    ├─ ErrorHandler                │                            │
│  Obs.    │    ├─ ObservabilityManager (WIRED)│                            │
│  Layer   │    │   ├─ MetricsCollector        │                            │
│          │    │   ├─ TracingManager (OTel)   │                            │
│          │    │   └─ HealthMonitor           │                            │
│          │    ├─ TenantContext               │                            │
│          │    │   ├─ mcpClientManager (NEW)  │                            │
│          │    │   └─ a2aClient (NEW)         │                            │
│          │    └─ A2AServer (NEW)             │                            │
│          │        ├─ AgentCardEndpoint       │                            │
│          │        ├─ TaskManager             │                            │
│          │        └─ MessageHandler          │                            │
├──────────┴───────────────────────────────────┴───────────────────────────┤
│  Adapters: memory, convex, redis, sqlite, file                            │
└──────────────────────────────────────────────────────────────────────────┘

External:
  ┌──────────────────────┐     ┌───────────────────────┐
  │   MCP Servers        │     │  Remote A2A Agents    │
  │ (filesystem, github, │◄────┤  (any A2A-compliant   │
  │  databases, APIs)    │     │   agent system)        │
  └──────────────────────┘     └───────────────────────┘
```

### New Component Boundaries

| New Component | Responsibility | Communicates With | Package Location |
|---------------|---------------|-------------------|------------------|
| `McpClientManager` | Manages lifecycle of MCP client connections (one per server config); exposes tool lists and callTool | NodeRegistry (registers MCP tool nodes dynamically), TenantContext | `@f8synapse/engine` or `@f8synapse/mcp` |
| `McpToolNode` | Node type that calls a specific MCP tool via McpClientManager | McpClientManager at execution time | `@f8synapse/nodes-mcp` (new package) |
| `McpServerAdapter` | Exposes engine workflows as MCP tools (engine-as-server) | WorkflowEngine.executeWorkflow | `@f8synapse/engine` HTTP layer |
| `A2AServer` | HTTP endpoint that implements A2A protocol; maps incoming tasks to workflow executions | WorkflowEngine, TaskManager | `@f8synapse/engine` HTTP layer |
| `TaskManager` | Tracks A2A task lifecycle (submitted → working → completed/failed); maps task IDs to execution IDs | StorageManager (for durable task state), A2AServer | `@f8synapse/engine` |
| `A2AClient` | Calls remote A2A agents from within workflow nodes; handles discovery, auth, polling | A2AAgentNode, remote HTTP endpoints | `@f8synapse/nodes-ai` or `@f8synapse/a2a` |
| `A2AAgentNode` | Workflow node that delegates to a remote A2A agent; wraps A2AClient | A2AClient | `@f8synapse/nodes-ai` |
| `ParallelExecutionManager` | Replaces broken DAG parallel logic; uses immutable snapshots + merge at join points | ExecutionOrchestrator | `@f8synapse/engine` |
| `ObservabilityManager` (wired) | Already built; needs wiring into WorkflowEngine execution hooks via ExecutionHooks | WorkflowEngine (beforeNode/afterNode hooks), OpenTelemetry exporters | `@f8synapse/engine` |

---

## Data Flow

### MCP Client Integration Flow

```
Workflow Definition
    │  (node type: "mcp_tool", config: { server: "filesystem", tool: "read_file" })
    ▼
ExecutionOrchestrator.executeNode()
    │
    ▼
NodeRegistry.get("mcp_tool")  ──►  McpToolNode.execute(config, context)
                                        │
                                        ▼
                               McpClientManager.callTool(
                                   server: config.server,
                                   tool:   config.tool,
                                   args:   resolvedArgs
                               )
                                        │
                                        ▼
                               MCP Transport (stdio or StreamableHTTP)
                                        │
                                        ▼
                               External MCP Server
                                        │
                                 (tool response)
                                        │
                               McpToolNode returns NodeResult
                                        │
                               Orchestrator stores in execution.results[nodeId]
```

### A2A Server Flow (Engine Receiving Tasks)

```
External A2A Client
    │  POST /a2a  (JSON-RPC: a2a_sendMessage)
    ▼
A2AServer.handleMessage()
    │  validates agent card capabilities
    ▼
TaskManager.createTask(contextId, message)
    │  taskId returned immediately (202 Accepted)
    ▼
WorkflowEngine.executeWorkflow(mappedWorkflow, inputs, { waitForCompletion: false })
    │  async background execution
    ▼
ExecutionOrchestrator → nodes → results
    │
    ▼
TaskManager.updateTask(taskId, status: "completed", artifacts: [...])
    │
    ├── SSE stream updated (if client is subscribed via SubscribeToTask)
    └── Webhook called (if CreateTaskPushNotificationConfig was used)
```

### A2A Client Flow (Engine Calling Remote Agents)

```
Workflow Definition
    │  (node type: "a2a_agent", config: { agentCardUrl: "...", skill: "..." })
    ▼
ExecutionOrchestrator → A2AAgentNode.execute()
    │
    ▼
A2AClient.discover(agentCardUrl)          ← fetches /.well-known/agent-card.json
    │
    ▼
A2AClient.sendMessage(skill, inputParts)  ← POST JSON-RPC a2a_sendMessage
    │
    ├── streaming:  SSE subscription → yields artifacts as they arrive
    └── polling:    GetTask polling until terminal state
    │
    ▼
A2AAgentNode returns NodeResult with artifacts as data
```

### Parallel Execution Fix Flow

Current broken pattern:
```
executeDAG():
    Promise.all([nodeA, nodeB, nodeC])  ← all read/write shared execution object
        nodeA writes execution.variables["x"] = "from A"
        nodeB writes execution.variables["x"] = "from B"  ← overwrites A, nondeterministic
```

Fixed pattern with immutable snapshots:
```
executeDAG():
    snapshot = deepClone(execution.variables, execution.results) at batch start
    Promise.all([nodeA(snapshot), nodeB(snapshot), nodeC(snapshot)])
        each node reads from snapshot (immutable, no conflicts)
        each node returns its own local delta: { variables: {...}, results: {...} }
    mergeDeltas(execution, [deltaA, deltaB, deltaC])
        merge is deterministic: last writer by nodeId alphabetical order (or explicit priority)
    execution is updated once, atomically, after all parallel nodes complete
```

### Observability Wiring Flow

```
WorkflowEngine.executeWorkflow()
    │
    ├─ observability.onWorkflowStarted(workflowId, executionId)  ← new call
    │
    ▼
createOrchestratorWithHooks():
    hooks.beforeNode = async (workflow, exec, nodeId) => {
        await createCheckpoint(exec, nodeId)
        await observability.onNodeStarted(executionId, nodeId, nodeType)  ← new
    }
    hooks.afterNode = async (workflow, exec, nodeId) => {
        await updateExecutionState(exec)
        await observability.onNodeExecuted(executionId, nodeId, nodeType, duration, success)  ← new
    }
    │
    ▼
ExecutionOrchestrator (unchanged interface)
    │
    ▼
WorkflowEngine (completion):
    observability.onWorkflowCompleted(executionId, status, duration)  ← new
    │
    ▼
OpenTelemetry Exporter (Jaeger, Datadog, Honeycomb, etc.)
    or in-memory metrics for dashboard
```

---

## Architectural Patterns

### Pattern 1: MCP Client Pooling via McpClientManager

**What:** A singleton (per tenant) that manages a pool of MCP client connections, one per configured server. Clients are created lazily on first use and reused across node executions within the same tenant.

**When to use:** Any workflow node that needs to call MCP tools.

**Trade-offs:** Connection reuse reduces latency; requires lifecycle management (close connections on engine shutdown). stdio transport requires subprocess management.

**Example:**
```typescript
// In TenantContext (extended)
interface TenantContext {
  // ... existing fields
  mcpClients?: McpClientManager;
}

// McpClientManager
class McpClientManager {
  private clients = new Map<string, Client>(); // server name -> MCP Client

  async callTool(serverName: string, toolName: string, args: Record<string, unknown>) {
    const client = await this.getOrConnect(serverName);
    return client.callTool({ name: toolName, arguments: args });
  }

  private async getOrConnect(serverName: string): Promise<Client> {
    if (this.clients.has(serverName)) return this.clients.get(serverName)!;
    const config = this.serverConfigs.get(serverName);
    const transport = config.type === 'stdio'
      ? new StdioClientTransport({ command: config.command, args: config.args })
      : new StreamableHTTPClientTransport({ url: config.url });
    const client = new Client({ name: 'f8synapse', version: '1.0.0' });
    await client.connect(transport);
    this.clients.set(serverName, client);
    return client;
  }
}
```

### Pattern 2: A2A Task-to-Execution Mapping

**What:** The A2AServer maintains a durable mapping between A2A task IDs and engine execution IDs. This lets clients poll for task status even after server restarts. The mapping is stored in the existing StorageManager.

**When to use:** Whenever the engine exposes itself as an A2A server.

**Trade-offs:** Adds one storage key per A2A task. For high-volume agents, this could accumulate — implement TTL-based cleanup.

**Example:**
```typescript
// A2A task lifecycle maps to engine execution lifecycle
class TaskManager {
  async createTask(contextId: string, message: A2AMessage): Promise<A2ATask> {
    const taskId = crypto.randomUUID();
    const task: A2ATask = {
      id: taskId, contextId,
      status: { state: 'submitted', timestamp: new Date().toISOString() },
      history: [message],
      artifacts: []
    };
    await this.store.saveTask(task);
    return task;
  }

  // Called by WorkflowEngine event bus subscription
  async onExecutionCompleted(executionId: string, result: WorkflowExecution) {
    const taskId = await this.store.getTaskIdForExecution(executionId);
    if (!taskId) return;
    await this.store.updateTask(taskId, {
      status: { state: 'completed', timestamp: new Date().toISOString() },
      artifacts: [{ name: 'result', parts: [{ type: 'data', data: result.results }] }]
    });
    this.sseClients.get(taskId)?.send(taskUpdateEvent);
  }
}
```

### Pattern 3: Immutable Snapshot Parallel Execution

**What:** Before executing a parallel batch, the orchestrator takes an immutable snapshot of `execution.variables` and `execution.results`. Each node in the batch receives the snapshot (not the live object). After all nodes complete, their deltas are merged back.

**When to use:** All DAG parallel node execution.

**Trade-offs:** Deep clone has cost proportional to execution state size. For large result payloads this can be meaningful — consider shallow clone with copy-on-write semantics as an optimization.

**Example:**
```typescript
// In ExecutionOrchestrator.executeDAG() — fixed version
private async executeParallelBatch(
  workflow: WorkflowDefinition,
  execution: WorkflowExecution,
  nodeIds: string[]
): Promise<void> {
  // Snapshot is immutable — each node reads from this, writes to its own delta
  const snapshot = {
    variables: structuredClone(execution.variables),
    results: structuredClone(execution.results)
  };

  const deltas = await Promise.all(nodeIds.map(async (nodeId) => {
    const localExecution = { ...execution, variables: { ...snapshot.variables }, results: { ...snapshot.results } };
    await this.executeSingleNodeInDAG(workflow, localExecution, nodeId);
    return {
      nodeId,
      newResult: localExecution.results[nodeId],
      newVariables: { [`${nodeId}_result`]: localExecution.results[nodeId]?.data, last_result: localExecution.results[nodeId]?.data }
    };
  }));

  // Deterministic merge — apply all deltas to shared execution
  for (const delta of deltas) {
    execution.results[delta.nodeId] = delta.newResult;
    Object.assign(execution.variables, delta.newVariables);
  }
}
```

### Pattern 4: ExecutionHooks as the Observability Integration Point

**What:** The existing `ExecutionHooks` interface (`beforeNode`, `afterNode`) on `ExecutionOrchestrator` is the correct seam for wiring ObservabilityManager. No changes to the Orchestrator are needed — only the factory function needs updating.

**When to use:** Immediately — this is the fix for ObservabilityManager not being wired.

**Trade-offs:** Hooks are sequential; if observability calls are slow they block execution. Wrap in fire-and-forget with error swallowing for non-critical metrics.

**Example:**
```typescript
// In WorkflowEngine.createOrchestratorWithHooks() — extended
private createOrchestratorWithHooks(
  execution: PersistentWorkflowExecution,
  enableCheckpoints: boolean
): ExecutionOrchestrator {
  const hooks: ExecutionHooks = {
    beforeNode: async (_workflow, _exec, nodeId) => {
      if (enableCheckpoints && nodeId) {
        await this.createCheckpoint(execution, nodeId);
      }
      // NEW: non-blocking observability
      this.observability?.onNodeStarted(execution.id, nodeId, _workflow.nodes[nodeId]?.type ?? 'unknown')
        .catch(err => logger.warn('observability.onNodeStarted failed', { err }));
    },
    afterNode: async (_workflow, exec, nodeId) => {
      await this.updateExecutionState(execution);
      // NEW: timing captured in prepareAndExecuteNode, passed here
      this.observability?.onNodeExecuted(execution.id, nodeId, ...)
        .catch(err => logger.warn('observability.onNodeExecuted failed', { err }));
    },
  };
  return new ExecutionOrchestrator(this.nodeRegistry, this.orchestrator.getCircuitBreakerRegistry(), this.tenantContext, hooks);
}
```

---

## Recommended Project Structure

```
packages/
├── engine/                        # Core (already exists)
│   └── src/
│       ├── engine/
│       │   ├── WorkflowEngine.ts  # Add observability wiring, A2AServer registration
│       │   ├── ExecutionOrchestrator.ts  # Fix DAG race condition
│       │   ├── mcp/               # NEW
│       │   │   └── McpClientManager.ts
│       │   ├── a2a/               # NEW
│       │   │   ├── A2AServer.ts
│       │   │   ├── TaskManager.ts
│       │   │   └── AgentCard.ts
│       │   └── interfaces/
│       │       └── IA2ATaskStore.ts  # NEW — extends IExecutionStore
│       ├── observability/         # Already exists — wire in factory.ts
│       └── ...
├── nodes-core/                    # Existing
├── nodes-ai/                      # Existing — add A2AAgentNode
├── nodes-mcp/                     # NEW PACKAGE
│   └── src/
│       ├── McpToolNode.ts
│       ├── McpResourceNode.ts
│       └── index.ts
└── adapter-*/                     # Existing
```

### Structure Rationale

- **`engine/src/engine/mcp/`** — McpClientManager lives in the engine package because it needs access to TenantContext lifecycle. The actual MCP tool nodes go in a separate package to keep the engine lean.
- **`engine/src/engine/a2a/`** — A2AServer and TaskManager are engine concerns; they bind to WorkflowEngine's executeWorkflow API.
- **`packages/nodes-mcp/`** — Separate package so consumers who don't need MCP don't pull in the `@modelcontextprotocol/sdk` dependency.
- **Observability stays in `engine/`** — Already there; just needs wiring. No new package needed.

---

## Anti-Patterns

### Anti-Pattern 1: MCP Tools as Singleton Global State

**What people do:** Register all MCP servers at startup globally, sharing connections across all tenants.

**Why it's wrong:** Multi-tenant isolation is a core engine principle. Tenant A's MCP server config and credentials must not be accessible to Tenant B's execution context. Shared connections leak auth context.

**Do this instead:** McpClientManager lives inside TenantContext, one instance per tenant. Each tenant independently configures its MCP servers via EngineFactoryConfig.

### Anti-Pattern 2: A2A Tasks Without Durable State

**What people do:** Keep A2A task state only in memory, relying on the in-process TaskManager.

**Why it's wrong:** Workflow executions can take minutes or hours. Server restarts lose all in-flight task state. A2A clients polling GetTask after a restart get 404.

**Do this instead:** Persist A2A task state to the existing StorageManager (add a `saveTask`/`loadTask` method to IExecutionStore). Tasks survive restarts.

### Anti-Pattern 3: Parallel Execution Without Snapshots

**What people do:** Pass the live `execution` object to all parallel nodes (the current broken approach).

**Why it's wrong:** JavaScript objects are reference types. Concurrent async writes to `execution.variables` produce nondeterministic results — last write wins based on microtask scheduling order, which varies by V8 version and runtime load.

**Do this instead:** Snapshot before the batch, pass copies to each node, merge deltas after `Promise.all()` settles. This is the immutable snapshot pattern described above.

### Anti-Pattern 4: Synchronous ObservabilityManager calls in execution hot path

**What people do:** `await observability.onNodeExecuted(...)` directly in the beforeNode/afterNode hooks.

**Why it's wrong:** If the observability backend is slow or throws, it blocks or breaks the execution. Observability is a side effect, not a precondition.

**Do this instead:** Fire-and-forget with `.catch(logger.warn)`. If you need guaranteed delivery, push to an internal queue (simple in-memory array with async drain) and process outside the execution hot path.

### Anti-Pattern 5: Single ParallelNode for Fan-Out Fan-In

**What people do:** Attempt to model parallel execution as a single `parallel` node type with `branches` config.

**Why it's wrong:** The current `ParallelNode` stub returns metadata that nothing reads. Even if fixed, having a special node type for parallelism fights the DAG model already in the Orchestrator, creating two parallel (pun intended) systems that must be kept in sync.

**Do this instead:** Fix the existing DAG execution engine to correctly identify and execute independent nodes concurrently. Parallelism is an Orchestrator concern, not a node concern. Retire or repurpose the ParallelNode type.

---

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| MCP Servers (filesystem, GitHub, DB, etc.) | McpClientManager with stdio or StreamableHTTP transport | Lazy connect, pool per server name, close on engine shutdown |
| Remote A2A Agents | A2AClient: POST JSON-RPC to agent URL; poll or SSE for updates | Fetch AgentCard first for capability discovery and auth scheme |
| OpenTelemetry Collector | TracingManager wraps OTel SDK; exporters configured at init | Use OTLP/HTTP exporter to collector; avoid direct Jaeger/Datadog SDK coupling |
| Incoming A2A Requests | A2AServer: HTTP server (or Express/Hono middleware) at `/a2a` endpoint; AgentCard at `/.well-known/agent-card.json` | Can be a standalone server or mounted on consumer app's HTTP server |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| WorkflowEngine ↔ ObservabilityManager | Direct method calls via ExecutionHooks; fire-and-forget | ObservabilityManager should be optional — null-object pattern if not configured |
| WorkflowEngine ↔ A2AServer | A2AServer calls `engine.executeWorkflow()` and subscribes to IEventBus for completion | Requires IEventBus to be configured on TenantContext |
| McpToolNode ↔ McpClientManager | McpToolNode receives McpClientManager reference via TenantContext at execute time | Avoids coupling node packages to engine internals |
| A2AAgentNode ↔ A2AClient | A2AAgentNode creates or receives A2AClient instance; delegates entirely | A2AClient should be constructable without TenantContext for testability |
| TaskManager ↔ IExecutionStore | TaskManager needs its own store namespace or an extended IExecutionStore interface | Avoid polluting execution store schema with A2A task fields; use separate prefix or table |

---

## Build Order (Phase Dependencies)

The following dependency chain determines what must be built before what:

```
Phase 1 (Foundation — unblocks everything):
  Fix DAG race condition (ExecutionOrchestrator)
    └── Required by: all parallel-executing workflows; A2A task execution
  Wire ObservabilityManager into WorkflowEngine factory
    └── Required by: production monitoring, A2A task tracing

Phase 2 (MCP Integration — independent of A2A):
  McpClientManager (engine package)
    └── Requires: TenantContext extension, lifecycle hooks
  McpToolNode (nodes-mcp package)
    └── Requires: McpClientManager
  McpServerAdapter (optional — expose engine as MCP server)
    └── Requires: WorkflowEngine stable API

Phase 3 (A2A Integration — requires Phase 1):
  TaskManager + A2ATask persistence
    └── Requires: IExecutionStore extension, Phase 1 stable
  A2AServer (HTTP layer)
    └── Requires: TaskManager, WorkflowEngine, IEventBus wired
  A2AClient + A2AAgentNode
    └── Requires: A2A protocol understanding, can be parallel with A2AServer

Phase 4 (Security Hardening — can overlap Phase 2/3):
  AgentNode RCE fix (isolated-vm)
  Auth middleware for A2AServer
  TenantContext rate limiting enforcement
  Input sanitization for MCP tool args
```

---

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 0-100 concurrent executions | Current in-process model is fine; ObservabilityManager with in-memory metrics; single A2AServer instance |
| 100-10K concurrent executions | StorageManager must be Redis or Convex (not SQLite/File); ObservabilityManager should export to external collector (OTLP); A2AServer needs connection pooling for SSE clients |
| 10K+ concurrent executions | ExecutionOrchestrator per execution should be stateless; execution state fully externalized to Redis cluster; A2AServer should be horizontally scalable with sticky sessions for SSE streams (or migrate to WebSocket with shared pub/sub) |

### Scaling Priorities

1. **First bottleneck:** In-memory execution state — all executions compete for the same Node.js event loop. StorageManager backend selection is the primary lever.

2. **Second bottleneck:** MCP client connections — each stdio-transport MCP server is a subprocess. High concurrency can exhaust process limits. Implement connection pooling with max connection cap per server per tenant.

3. **Third bottleneck:** A2A SSE streams — each subscribed A2A client holds an open HTTP connection. At scale, use Redis pub/sub to broadcast task updates to all server instances; each instance relays to its locally connected SSE clients.

---

## Sources

- Source code inspection: `/packages/engine/src/engine/ExecutionOrchestrator.ts` (direct)
- Source code inspection: `/packages/engine/src/engine/WorkflowEngine.ts` (direct)
- Source code inspection: `/packages/engine/src/observability/ObservabilityManager.ts` (direct)
- Source code inspection: `/packages/nodes-core/src/nodes/logic/ParallelNode.ts` (direct)
- Source code inspection: `/packages/engine/src/engine/types.ts` — TenantContext (direct)
- MCP Specification: https://modelcontextprotocol.io/specification/2025-11-25 (MEDIUM confidence — spec is authoritative but integration patterns are inferred)
- MCP TypeScript SDK: https://github.com/modelcontextprotocol/typescript-sdk (MEDIUM confidence — v2 pre-alpha, v1.x is production-stable)
- A2A Protocol Specification v0.3.0: https://a2a-protocol.org/latest/specification/ (MEDIUM confidence — protocol is 0.3.0 stable, TypeScript SDK is a2a-js)
- A2A Google Announcement: https://developers.googleblog.com/en/a2a-a-new-era-of-agent-interoperability/ (HIGH confidence — primary source)
- OpenTelemetry AI Agent Observability: https://opentelemetry.io/blog/2025/ai-agent-observability/ (MEDIUM confidence — draft semantic conventions, not yet stable)
- Existing analysis documents: `/analysis/04-TECHNICAL-ASSESSMENT.md` (direct, HIGH confidence for bug identification)

---
*Architecture research for: f8synapse-engine — MCP, A2A, Parallel Sync, Observability milestone*
*Researched: 2026-02-21*

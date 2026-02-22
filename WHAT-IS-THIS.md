# f8synapse-engine: What Is This Thing, Really?

> A brutally honest guide -- built from reading all 128 source files, not the docs.

---

## The 5-Year-Old Explanation

Imagine you have a bunch of toy robots. One robot can fetch things from the internet. Another robot can talk to ChatGPT. Another can make decisions ("if the weather is bad, stay inside"). Another can do math.

**f8synapse-engine is the playroom where these robots work together.** You tell them: "Robot 1, go fetch the weather. Robot 2, look at what Robot 1 found. Robot 3, if it's raining, tell Mom."

That's it. It's a system where you line up tasks, connect them together, and they run automatically -- one after another, or side by side.

The special part? These robots are designed to work with **AI** (like ChatGPT, Claude, Gemini). So you can build chains where an AI reads something, thinks about it, makes a decision, calls another AI, and sends you the result -- all without you clicking anything.

---

## What It Actually Does (Plain English)

f8synapse-engine is a **workflow engine** -- software that runs a series of steps in order. Think of it like a recipe:

1. **Step 1**: Fetch data from a website
2. **Step 2**: Ask ChatGPT to analyze it
3. **Step 3**: If the analysis says "urgent", send an alert
4. **Step 4**: Save everything to a database

Each step is called a **"node"**. Nodes are connected together into a **"workflow"**. The engine runs the workflow, passing data from one node to the next.

### What nodes exist today (verified from source code)?

| Category | Nodes | What They Do |
|----------|-------|-------------|
| **AI** | `ai_completion`, `llm`, `langchain`, `agent`, `vector_search` | Talk to OpenAI, Anthropic, Gemini. Run LangChain agents with tools. Do vector/semantic search. |
| **Logic** | `conditional`, `switch`, `loop`, `parallel` | If/else branching, switch statements, loops, run things side-by-side |
| **Data** | `http_request`, `data_transform`, `code` | Fetch URLs, transform data, run custom JavaScript code (sandboxed in isolated-vm) |
| **Integration** | `mcp_tool`, `a2a_agent`, `subworkflow`, `queue_publish`, `queue_consume` | Call MCP tool servers, delegate to other AI agents (A2A protocol), run nested workflows, publish/consume from message queues |
| **Utility** | `set`, `log`, `wait`, `assert`, `end`, `text_process`, `template_render` | Set variables, log things, pause, validate data, format text |

### The big features (all verified in actual code):

- **Multi-tenant**: Each user/organization gets a completely isolated engine. Their secrets, data, and executions never mix. This is not just an idea -- every class takes a `TenantContext` with isolated secrets, providers, rate limits, and storage.
- **Multiple AI providers**: OpenAI, Anthropic, Gemini, OpenRouter -- all built in with real adapter implementations. Each tenant can use different providers per-node.
- **Resilience**: Real retry logic with exponential backoff + jitter, circuit breakers (with closed/open/half-open states), and configurable timeouts on every node execution.
- **Checkpoints & resume**: The engine saves progress mid-workflow. If something crashes, you pass a checkpoint ID and it picks up exactly where it left off.
- **DAG execution**: The orchestrator builds a dependency graph, detects linear vs. branching workflows, and runs independent nodes in parallel using `structuredClone` snapshots to prevent state corruption.
- **MCP support**: Connect to any MCP (Model Context Protocol) tool server -- the same protocol Claude Code uses. Real implementation with client pooling and tool name prefixing.
- **A2A support**: Google's Agent-to-Agent protocol. Full Express server that exposes your workflow as an A2A agent, plus a node that delegates to remote agents. Both JSON-RPC and REST transports.
- **Durable storage**: 6 backends: Memory, File, SQLite, Redis, PostgreSQL, Convex. All implement the same `IExecutionStore` interface.
- **Sandboxed code execution**: Custom JavaScript runs in `isolated-vm` (a V8 sandbox with memory limits) with fallback to Node's `vm` module. User code can't access `process`, `require`, or the filesystem.
- **SSRF protection**: HTTP requests go through `validateURL()` which blocks private IPs, localhost, and non-HTTP protocols. Re-validates after query params are appended.
- **Variable system**: `{{variable}}` syntax with deep nested access (`{{node.data.users[0].email}}`), result references between nodes, and unresolved variable warnings.

---

## Is This Useful? Or Did We Reinvent the Wheel?

### The Honest Assessment

**Yes, it's useful. No, it's not a full reinvention.** Here's the breakdown:

#### What Exists Already (The Competition)

| Tool | What It Does | How f8synapse Is Different |
|------|-------------|--------------------------|
| **n8n / Zapier** | Visual workflow automation | f8synapse is **code-first and AI-native**. n8n is great for connecting Slack to Google Sheets. f8synapse is built for AI chains where an LLM decides what happens next. No visual editor needed -- workflows are JSON that AI agents can generate programmatically. |
| **Temporal** | Durable workflow orchestration | Temporal is battle-tested for production microservices but needs a separate server cluster. f8synapse embeds directly in your app with `npm install`. Trade-off: Temporal scales better for massive distributed systems. |
| **BullMQ** | Job queues | BullMQ processes individual background jobs. f8synapse is a full workflow graph with branching, conditions, AI calls, checkpoints, and state passing between steps. |
| **LangChain / LangGraph** | AI agent frameworks | f8synapse *includes* LangChain as a node type but adds the wrapper: persistence, multi-tenancy, circuit breakers, non-AI nodes like HTTP and code. LangChain is the brain; f8synapse is the body. |
| **Inngest** | Event-driven serverless functions | Similar concept but Inngest is a hosted platform. f8synapse is self-hosted, embeddable, and built for multi-tenant SaaS where each customer gets isolation. |

#### The Unique Value (The Gap It Fills)

> **"I'm building a SaaS product where each customer can create AI-powered automations, and I need tenant isolation, multiple AI providers, resilience, and persistence -- without running a separate orchestration server."**

If that's your problem, nothing off-the-shelf does exactly this. You'd need to glue together Temporal + LangChain + a secrets manager + a tenant isolation layer + MCP + A2A yourself.

#### Where It Falls Short (Honest Gaps)

- **No visual editor**: This is code/JSON only. If you want drag-and-drop, look at n8n.
- **No built-in scheduling/cron**: You trigger workflows from your own app. There's no built-in scheduler.
- **Not battle-tested yet**: This is v0.0.0. It has 32 test files and solid architecture, but it hasn't been through production fire.
- **LangChain tool execution is simulated in some places**: The `simulateToolExecution` method in `LangChainNode` returns fake results for some default tools. Real integrations need custom tool implementations passed in.
- **No auth layer**: Multi-tenancy isolates tenants, but there's no built-in authentication (you bring your own).
- **Single-process**: Not designed for distributed clusters. It's an embeddable library, not a platform.

---

## How to Use It in Your App

### Installation

```bash
# Core packages
npm install @f8synapse/engine @f8synapse/nodes-core

# Optional: AI nodes (OpenAI, Anthropic, Gemini, LangChain)
npm install @f8synapse/nodes-ai

# Optional: MCP tool support (call any MCP server)
npm install @f8synapse/nodes-mcp

# Optional: Agent-to-Agent delegation (Google A2A protocol)
npm install @f8synapse/nodes-a2a
```

### Basic Setup (5 Minutes)

```typescript
import { createWorkflowEngine, NodeRegistry } from '@f8synapse/engine';
import { registerCoreNodes } from '@f8synapse/nodes-core';
import { registerAiNodes } from '@f8synapse/nodes-ai';

// 1. Create a node registry with all available nodes
const registry = new NodeRegistry();
registerCoreNodes(registry);  // http_request, code, conditional, loop, etc.
registerAiNodes(registry);    // ai_completion, langchain, llm, agent, etc.

// 2. Create an engine for a specific tenant (customer)
const engine = createWorkflowEngine(
  { tenantId: 'customer-123' },
  {
    nodeRegistry: registry,
    storage: { provider: 'memory' },  // or 'sqlite', 'redis', 'postgres', 'convex'
    secrets: {
      provider: 'memory',
      initialData: {
        'OPENAI_API_KEY': 'sk-...',
      }
    }
  }
);

// 3. Define a workflow (just JSON!)
const workflow = {
  version: 2,
  name: 'analyze-website',
  start: 'fetch',
  variables: { target_url: 'https://example.com' },
  nodes: {
    fetch: {
      id: 'fetch',
      type: 'http_request',
      config: { url: '{{target_url}}', method: 'GET' },
      next: 'analyze'
    },
    analyze: {
      id: 'analyze',
      type: 'ai_completion',
      config: {
        provider: 'openai',
        model: 'gpt-4o-mini',
        prompt: 'Summarize this webpage content: {{fetch.data}}'
      },
      next: 'check'
    },
    check: {
      id: 'check',
      type: 'conditional',
      config: {
        condition: '{{analyze.output}} contains "important"',
        then: 'alert',
        else: 'done'
      }
    },
    alert: {
      id: 'alert',
      type: 'http_request',
      config: {
        url: 'https://hooks.slack.com/your-webhook',
        method: 'POST',
        body: { text: 'Important finding: {{analyze.output}}' }
      },
      next: 'done'
    },
    done: {
      id: 'done',
      type: 'end',
      config: {}
    }
  }
};

// 4. Run it!
const result = await engine.executeWorkflow(workflow, {
  target_url: 'https://news.ycombinator.com'
});

console.log(result.status);  // 'completed' | 'completed_with_errors' | 'failed'
console.log(result.results); // results from each node
```

### Using the Fluent Builder (Cleaner Syntax)

```typescript
import { workflow } from '@f8synapse/sdk';

const def = workflow('my-pipeline')
  .variables({ apiKey: 'abc', targetUrl: 'https://api.example.com' })
  .node('fetch', 'http_request', { url: '{{targetUrl}}' })
  .node('transform', 'code', {
    code: `
      const data = input.last_result;
      return data.items.filter(item => item.score > 0.8);
    `
  })
  .node('summarize', 'ai_completion', {
    provider: 'openai',
    prompt: 'Summarize these results: {{transform}}'
  })
  .build();

const result = await engine.executeWorkflow(def);
```

### Adding MCP Tools (Connect to Any MCP Server)

```typescript
import { McpClientManager, McpToolNode } from '@f8synapse/nodes-mcp';

// Register MCP node type
registry.registerByType('mcp_tool', new McpToolNode());

// Attach MCP client manager to tenant context
tenantContext.mcp = new McpClientManager();

// Use in a workflow -- call any MCP tool server
const workflow = {
  version: 2,
  name: 'file-processor',
  start: 'read_file',
  nodes: {
    read_file: {
      id: 'read_file',
      type: 'mcp_tool',
      config: {
        serverName: 'filesystem',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
        toolName: 'filesystem__read_file',
        toolArgs: { path: '/tmp/data.json' }
      }
    }
  }
};
```

### Agent-to-Agent Delegation (A2A Protocol)

```typescript
import { A2AAgentNode } from '@f8synapse/nodes-a2a';

// Your workflow can delegate to another AI agent
const workflow = {
  version: 2,
  name: 'multi-agent',
  start: 'ask_researcher',
  nodes: {
    ask_researcher: {
      id: 'ask_researcher',
      type: 'a2a_agent',
      config: {
        agentBaseUrl: 'http://research-agent.example.com',
        messageText: 'Find the latest papers on transformer architectures'
      },
      next: 'summarize'
    },
    summarize: {
      id: 'summarize',
      type: 'ai_completion',
      config: {
        provider: 'anthropic',
        prompt: 'Create an executive summary: {{ask_researcher.data}}'
      }
    }
  }
};
```

### Exposing Your Workflow as an A2A Agent

```typescript
import { startA2AServer } from '@f8synapse/nodes-a2a';

// Turn your workflow engine into an A2A-compatible agent server
await startA2AServer({
  port: 3000,
  agentCard: {
    name: 'My Workflow Agent',
    description: 'Processes data and generates reports',
    url: 'http://localhost:3000',
  },
  engine: engine,
  executionStore: store,
});
// Other agents can now discover and delegate tasks to you!
```

### Checkpoint & Resume (Crash Recovery)

```typescript
// Enable checkpoints (on by default)
const result = await engine.executeWorkflow(workflow, inputs, {
  enableCheckpoints: true,
});

// If something crashes, get the last checkpoint and resume
const checkpoints = await engine.getExecutionCheckpoints(result.id);
const lastCheckpoint = checkpoints[checkpoints.length - 1];

const resumed = await engine.executeWorkflow(workflow, inputs, {
  resumeFromCheckpoint: lastCheckpoint.id,
});
```

---

## Real-World Use Cases

### 1. AI-Powered Customer Support Pipeline
Incoming email -> AI categorizes it -> Route to right team -> Draft response -> Human approves -> Send reply

### 2. Multi-Source Research Agent
User asks question -> Fetch from 3 APIs in parallel -> AI synthesizes results -> Format report -> Email to user

### 3. SaaS Automation Platform (Multi-Tenant)
Each customer creates their own workflows through your UI. Tenant A's AI calls, secrets, and data are completely isolated from Tenant B. Each tenant gets different AI providers and rate limits.

### 4. Data Pipeline with AI
Pull CSV from S3 -> Parse rows -> AI enriches each row -> Filter by score -> Push to database -> Send summary

### 5. AI Agent Orchestration
Your agent gets a complex task -> Breaks into subtasks -> Delegates each to specialized agents (via A2A or MCP) -> Collects results -> Synthesizes answer

### 6. Monitoring & Alerting
Poll API on schedule -> AI analyzes for anomalies -> If anomaly found, run diagnostics workflow -> Post findings to Slack

---

## Architecture at a Glance

```
Your App
  |
  v
createWorkflowEngine({ tenantId: '...' })     <-- Factory creates isolated engine
  |
  v
WorkflowEngine                                  <-- Executes workflows for ONE tenant
  |-- NodeRegistry                              <-- Knows all node types (pluggable)
  |-- ExecutionOrchestrator                     <-- Runs nodes (sequential + parallel DAG)
  |     |-- CircuitBreakerRegistry              <-- Protects external services
  |     |-- VariableResolver                    <-- {{variable}} substitution (secure)
  |     |-- ErrorHandler                        <-- Retry + categorize errors
  |-- WorkflowValidator                         <-- Validates workflow before running
  |-- StorageManager                            <-- Persistence (memory/file/sqlite/redis/pg/convex)
  |-- TenantContext                             <-- Secrets, providers, HTTP, MCP, A2A
        |-- ISecretsAdapter                     <-- Per-tenant secret storage
        |-- IProviderRegistry                   <-- OpenAI, Anthropic, Gemini, OpenRouter
        |-- IMcpClientManager                   <-- MCP tool server connections
        |-- IA2AClientManager                   <-- A2A agent connections
```

---

## The Numbers (From Actual Source Code)

| Metric | Count |
|--------|-------|
| Source files | 128 |
| Test files | 32 |
| Packages | 9 (engine, sdk, nodes-core, nodes-ai, nodes-mcp, nodes-a2a, adapter-memory, adapter-convex, adapter-postgres) |
| Node types | 19+ |
| AI providers | 4 (OpenAI, Anthropic, Gemini, OpenRouter) |
| Storage backends | 6 (Memory, File, SQLite, Redis, PostgreSQL, Convex) |
| External runtime dependency | None -- the engine embeds in your app, no separate server |

---

## Bottom Line

**Should you use this?**

- **YES if**: You're building a multi-tenant SaaS where users need AI-powered automations, and you want an embeddable engine with tenant isolation, multiple AI providers, and resilience built in.

- **YES if**: You want to orchestrate AI agents (LangChain, MCP tools, A2A agents) in a structured workflow with checkpoints and error handling.

- **MAYBE if**: You need a lightweight workflow engine for internal tools and don't want the complexity of Temporal or the cost of a hosted platform.

- **NO if**: You need a visual drag-and-drop builder (use n8n). You need massive distributed scale (use Temporal). You need a mature, battle-tested production system right now (wait for v1.0).

---

*Generated from actual source code analysis of 128 source files across 9 packages. No documentation files were consulted -- only real TypeScript implementations.*

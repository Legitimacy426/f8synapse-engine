# Node Reference

Complete reference for all 25 node types in F8 Synapse Engine.

**Packages:**
- `@f8synapse/nodes-core` — 18 node types (logic, data, integration, utility, execution, workflow)
- `@f8synapse/nodes-ai` — 5 node types (AI, LLM, agent, vector search, LangChain)
- `@f8synapse/nodes-mcp` — 1 node type (MCP tool integration)
- `@f8synapse/nodes-a2a` — 1 node type (A2A agent delegation)

**Workflow JSON conventions used throughout this document:**
- `next` — ID of the next node to execute; omit on the last node
- `config` — node-specific configuration object
- Variable interpolation: `{{variableName}}` in string config values

---

## Logic Nodes

### ConditionalNode — type: `conditional`

Routes execution to one of two branches based on a boolean condition.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `condition` | `string \| boolean` | Yes | Expression to evaluate. Supports `===`, `!==`, `==`, `!=`, `>`, `<`, `>=`, `<=`, `contains`, `includes`, `&&`, `\|\|`. Use `{{variableName}}` for variable references. |
| `then` | `string` | Yes | Node ID to route to when condition is `true` |
| `else` | `string` | No | Node ID to route to when condition is `false`. Omit to end execution on false. |
| `data` | `any` | No | Additional data to merge into the evaluation context |

**Example:**

```json
{
  "check-score": {
    "id": "check-score",
    "type": "conditional",
    "config": {
      "condition": "{{score}} >= 80",
      "then": "pass-branch",
      "else": "fail-branch"
    },
    "next": "pass-branch"
  }
}
```

**Notes:** Condition strings support dot-notation for nested properties (`{{user.score}}`). Boolean operators (`&&`, `||`) are evaluated with lower precedence — multi-part conditions are split on these operators first.

---

### SwitchNode — type: `switch`

Routes execution to one of many branches by matching a value against a case map.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `value` | `any` | Yes | The value to match. Coerced to string for comparison. |
| `cases` | `Record<string, string>` | Yes | Map of value strings to node IDs |
| `default` | `string` | No | Node ID to route to when no case matches |

**Example:**

```json
{
  "route-by-status": {
    "id": "route-by-status",
    "type": "switch",
    "config": {
      "value": "{{status}}",
      "cases": {
        "active":   "active-handler",
        "pending":  "pending-handler",
        "archived": "archive-handler"
      },
      "default": "unknown-handler"
    }
  }
}
```

---

### LoopNode — type: `loop`

Iterates over an array and records per-iteration context. Each iteration's variables are captured in the output for downstream nodes.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `items` | `any[]` | Yes | Array to iterate over |
| `itemVariable` | `string` | No | Variable name for current item (default: `"item"`) |
| `indexVariable` | `string` | No | Variable name for current index (default: `"index"`) |
| `maxIterations` | `number` | No | Safety limit (default: `10000`; max: `1,000,000`) |

**Built-in loop variables available during iteration:** `loop_index`, `loop_item`, `loop_total`, `loop_first`, `loop_last`.

**Example:**

```json
{
  "process-items": {
    "id": "process-items",
    "type": "loop",
    "config": {
      "items": ["apple", "banana", "cherry"],
      "itemVariable": "fruit",
      "indexVariable": "i"
    },
    "next": "summarize"
  }
}
```

**Notes:** The loop node captures all iterations at once and returns `iterationContexts` — an array of per-iteration variable snapshots. Use a downstream node (e.g., `data_transform`) to process the collected results.

---

### ParallelNode — type: `parallel`

Executes multiple workflow branches concurrently, then merges results.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `branches` | `string[]` | Yes | Array of starting node IDs for each parallel branch (minimum 2) |
| `mode` | `"all" \| "race"` | No | `"all"` waits for all branches (default); `"race"` uses the first to complete |
| `mergeStrategy` | `"merge" \| "array"` | No | `"merge"` combines branch data into a single object keyed by branch ID (default); `"array"` produces an array of `{ branchId, success, data }` |

**Example:**

```json
{
  "fan-out": {
    "id": "fan-out",
    "type": "parallel",
    "config": {
      "branches": ["fetch-users", "fetch-products"],
      "mode": "all",
      "mergeStrategy": "merge"
    },
    "next": "combine-results"
  }
}
```

**Notes:** The orchestrator detects the `metadata.parallel = true` signal and spawns each branch with a structuredClone snapshot of the current variables. Each branch writes its result under `{branchNodeId}_result` in the merged variables to prevent last-writer-wins race conditions.

---

## Data Nodes

### DataTransformNode — type: `data_transform`

Transforms arrays and objects using one of 12 built-in operations.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `operation` | `string` | Yes | One of: `map`, `filter`, `reduce`, `sort`, `group`, `extract`, `merge`, `count`, `slice`, `unique`, `flatten`, `join` |
| `data` | `any` | No | Input data. Falls back to `last_result` from context if omitted. |
| `expression` | `string` | No | Required for `map`, `filter`, `reduce`. Dot-path expression (e.g., `"item.name"`) or aggregation keyword (`"sum"`, `"avg"`, `"max"`, `"min"`, `"count"`). |
| `key` | `string` | No | Required for `sort`, `group`. Property path to sort/group by. Optional for `unique`. |
| `fields` | `string[]` | No | Required for `extract`. Array of property paths to extract. |
| `value` | `any` | No | Required for `merge`. Value to merge with input data. |
| `limit` | `number` | No | For `slice` — number of items to take |
| `offset` | `number` | No | For `slice` — starting index (default: 0) |
| `separator` | `string` | No | For `join` — separator string (default: `","`) |

**Example:**

```json
{
  "filter-active": {
    "id": "filter-active",
    "type": "data_transform",
    "config": {
      "operation": "filter",
      "data": "{{users}}",
      "expression": "item.status === 'active'"
    },
    "next": "count-results"
  }
}
```

---

### TemplateRenderNode — type: `template_render`

Renders a Mustache-style template string with variable substitution.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `template` | `string` | Yes | Template string with `{{variableName}}` placeholders. Supports dot-notation, conditional expressions (`{{x ? a : b}}`), and filters (`{{arr\|join:', '}}`). |
| `variables` | `Record<string, any>` | No | Variables to interpolate. Merged with workflow context variables. |
| `format` | `"text" \| "html" \| "markdown"` | No | Output format (default: `"text"`). `"html"` auto-escapes HTML entities. |
| `options.escapeHtml` | `boolean` | No | Override HTML escaping (default: `true` for html format) |
| `options.preserveWhitespace` | `boolean` | No | Preserve whitespace in output (default: false) |
| `options.fallbackValue` | `string` | No | Value for undefined variables (default: `"[MISSING]"`) |

**Built-in template variables:** `current_date`, `current_datetime`, `execution_id`, `workflow_id`.

**Example:**

```json
{
  "render-email": {
    "id": "render-email",
    "type": "template_render",
    "config": {
      "template": "Dear {{user.name}},\n\nYour order {{orderId}} has shipped on {{current_date}}.",
      "variables": { "orderId": "ORD-123" },
      "format": "text"
    },
    "next": "send-email"
  }
}
```

---

### TextProcessNode — type: `text_process`

Performs string processing operations on text input.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `operation` | `string` | Yes | One of: `to_upper`, `to_lower`, `trim`, `replace`, `split`, `truncate`, `count` (or `count_words`), `regex_match` |
| `text` | `any` | Yes | Input text. Objects are JSON-stringified. |
| `options.search` | `string` | Required for `replace` | Pattern to search for (treated as regex) |
| `options.replace` | `string` | No | Replacement string (default: `""`) |
| `options.separator` | `string` | No | For `split` — delimiter (default: `","`) |
| `options.length` | `number` | Required for `truncate` | Max length |
| `options.ellipsis` | `boolean` | No | For `truncate` — append `"..."` (default: true) |
| `options.regex` | `string` | Required for `regex_match` | Regex pattern |
| `options.flags` | `string` | No | Regex flags (default: `"g"`) |

**Example:**

```json
{
  "clean-input": {
    "id": "clean-input",
    "type": "text_process",
    "config": {
      "operation": "trim",
      "text": "{{rawInput}}"
    },
    "next": "validate"
  }
}
```

---

## Utility Nodes

### SetNode — type: `set`

Sets one or more workflow variables. Variables set here are available to all downstream nodes via `{{variableName}}`.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `variables` | `Record<string, any>` | Yes | Key-value pairs to set in the workflow variable store |

**Example:**

```json
{
  "init-vars": {
    "id": "init-vars",
    "type": "set",
    "config": {
      "variables": {
        "maxRetries": 3,
        "status": "pending",
        "userId": "{{inputs.userId}}"
      }
    },
    "next": "next-step"
  }
}
```

---

### LogNode — type: `log`

Emits a structured log entry. Output is routed through the engine's logger (pino-based).

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `message` | `string` | Yes | Log message. Supports `{{variableName}}` interpolation. |
| `level` | `"info" \| "warn" \| "error" \| "debug"` | No | Log level (default: `"info"`) |
| `data` | `any` | No | Additional structured data to include in the log entry |

**Example:**

```json
{
  "log-result": {
    "id": "log-result",
    "type": "log",
    "config": {
      "level": "info",
      "message": "Processed {{count}} items",
      "data": { "tenantId": "{{tenantId}}" }
    },
    "next": "done"
  }
}
```

---

### WaitNode — type: `wait`

Pauses workflow execution for a specified duration or until a specific time.

**Config schema (provide one of):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `duration` | `number` | One of | Wait in milliseconds |
| `seconds` | `number` | One of | Wait in seconds |
| `minutes` | `number` | One of | Wait in minutes |
| `hours` | `number` | One of | Wait in hours |
| `until` | `string` | One of | ISO timestamp to wait until (e.g., `"2026-12-31T00:00:00Z"`) |

Maximum wait: 1 hour (3,600,000 ms).

**Example:**

```json
{
  "pause": {
    "id": "pause",
    "type": "wait",
    "config": { "seconds": 30 },
    "next": "retry-step"
  }
}
```

---

### AssertNode — type: `assert`

Validates one or more conditions. Fails the node if any assertion is false, blocking workflow progression.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `assertions` | `AssertionRule[]` | Yes | Array of assertion rules |
| `assertions[].name` | `string` | Yes | Human-readable assertion name |
| `assertions[].condition` | `string` | Yes | Condition expression (same syntax as ConditionalNode) |
| `assertions[].errorMessage` | `string` | No | Custom error message on failure |
| `stopOnFirstFailure` | `boolean` | No | Stop evaluating after first failure (default: `true`) |
| `data` | `any` | No | Data context for assertion evaluation (default: previous node results) |

**Example:**

```json
{
  "validate-response": {
    "id": "validate-response",
    "type": "assert",
    "config": {
      "assertions": [
        { "name": "status is 200", "condition": "{{status}} === 200", "errorMessage": "Expected HTTP 200" },
        { "name": "has data",      "condition": "{{data}} !== null",   "errorMessage": "Response data is null" }
      ],
      "stopOnFirstFailure": false
    },
    "next": "process-response"
  }
}
```

---

### EndNode — type: `end`

Terminates workflow execution. Optionally sets the final output and success flag.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `success` | `boolean` | No | Whether execution succeeded (default: `true`) |
| `output` | `any` | No | Final output data included in execution results |

**Example:**

```json
{
  "finish": {
    "id": "finish",
    "type": "end",
    "config": {
      "success": true,
      "output": { "processedCount": "{{count}}" }
    }
  }
}
```

---

## Integration Nodes

### HttpRequestNode — type: `http_request`

Makes outbound HTTP requests with SSRF protection (RFC 1918 / RFC 6598 private addresses are blocked).

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `url` | `string` | Yes | Target URL (must be HTTP or HTTPS) |
| `method` | `"GET" \| "POST" \| "PUT" \| "DELETE" \| "PATCH"` | No | HTTP method (default: `"GET"`) |
| `headers` | `Record<string, string>` | No | Additional request headers |
| `params` | `Record<string, any>` | No | Query parameters (GET requests only) |
| `body` | `any` | No | Request body (non-GET requests; auto-JSON-serialized) |
| `timeout` | `number` | No | Timeout in milliseconds (default: `10000`; range: 1000–60000) |
| `allowedDomains` | `string[]` | No | Domain allowlist for additional SSRF restriction |
| `isAlert` | `boolean` | No | Marks this as an alert request (capped at 5 per execution) |

**Example:**

```json
{
  "fetch-data": {
    "id": "fetch-data",
    "type": "http_request",
    "config": {
      "url": "https://api.example.com/items",
      "method": "GET",
      "headers": { "Authorization": "Bearer {{apiToken}}" },
      "params": { "limit": 10 },
      "timeout": 5000
    },
    "next": "process-data"
  }
}
```

**Notes:** The response is available at `execution.results['fetch-data']` as `{ status, statusText, headers, data }`. Non-2xx responses set `success: false` and include the response body in `data`.

---

### QueuePublishNode — type: `queue_publish`

Pushes a message to a Redis queue (RPUSH — compatible with QueueConsumeNode's BLPOP).

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `queue` | `string` | Yes | Redis queue name (list key) |
| `message` | `any` | Yes | Message to publish (auto-JSON-serialized) |
| `connectionString` | `string` | No | Redis connection string (default: `REDIS_URL` env var or `redis://localhost:6379`) |

**Example:**

```json
{
  "enqueue-job": {
    "id": "enqueue-job",
    "type": "queue_publish",
    "config": {
      "queue": "processing-jobs",
      "message": { "userId": "{{userId}}", "action": "process" }
    },
    "next": "done"
  }
}
```

---

### QueueConsumeNode — type: `queue_consume`

Consumes (blocking-pops) a message from a Redis queue. Waits up to `timeout` seconds.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `queue` | `string` | Yes | Redis queue name (list key) |
| `timeout` | `number` | No | Seconds to wait for a message (default: `5`) |
| `connectionString` | `string` | No | Redis connection string (default: `REDIS_URL` or `redis://localhost:6379`) |

**Example:**

```json
{
  "consume-job": {
    "id": "consume-job",
    "type": "queue_consume",
    "config": {
      "queue": "processing-jobs",
      "timeout": 10
    },
    "next": "handle-job"
  }
}
```

**Notes:** Returns `{ message: <parsed payload> }` on success, or `{ message: null, timeout: true }` if no message arrived within the timeout.

---

## Execution Nodes

### CodeNode — type: `code`

Executes arbitrary JavaScript in a sandboxed environment. Uses `isolated-vm` when available; falls back to Node.js `vm` module.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `code` | `string` | Yes | JavaScript code to execute. Has access to `input` (workflow variables) and `results` (previous node results). Return a value to set as node output. |
| `timeout` | `number` | No | Execution timeout in milliseconds (default: `10000`) |
| `memoryLimitMb` | `number` | No | Memory limit for isolated-vm (default: `128`) |

**Example:**

```json
{
  "compute": {
    "id": "compute",
    "type": "code",
    "config": {
      "code": "return { total: input.items.reduce((s, x) => s + x.price, 0) };",
      "timeout": 5000
    },
    "next": "log-total"
  }
}
```

**Notes:** `isolated-vm` provides stronger isolation (separate V8 isolate). The `vm` fallback shares the Node.js process but blocks access to `process`, `require`, `fs`, `module`, and `exports`. Neither variant can make network calls from within the code string.

---

## Workflow Nodes

### SubworkflowNode — type: `subworkflow`

Executes another workflow as a child of the current one. Supports both synchronous and asynchronous modes.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `workflowId` | `string` | Yes | ID, name, or Convex ID of the sub-workflow to execute |
| `inputs` | `Record<string, any>` | No | Variables to pass to the sub-workflow |
| `mode` | `"sync" \| "async"` | No | `"sync"` waits for completion (default); `"async"` returns immediately with execution ID |

**Example:**

```json
{
  "run-sub": {
    "id": "run-sub",
    "type": "subworkflow",
    "config": {
      "workflowId": "order-fulfillment",
      "inputs": { "orderId": "{{orderId}}", "tenantId": "{{tenantId}}" },
      "mode": "sync"
    },
    "next": "handle-sub-result"
  }
}
```

**Notes:** Recursion is detected and blocked. The sub-workflow shares the same `TenantContext` (same secrets, providers, and storage) as the parent workflow. In `"async"` mode, the node returns `{ executionId, status, message }` and does not wait for the sub-workflow to finish.

---

### WaitForApprovalNode — type: `wait_for_approval`

Pauses workflow execution until a human approves or rejects the pending step. The engine sets execution status to `paused` and publishes an `approval.requested` event. Resume via `engine.resumeFromCheckpoint()`.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `prompt` | `string` | No | Human-readable description of what needs to be approved |
| `timeoutMs` | `number` | No | Optional timeout in milliseconds (informational only; not enforced by the node itself) |

**Example:**

```json
{
  "approve-deploy": {
    "id": "approve-deploy",
    "type": "wait_for_approval",
    "config": {
      "prompt": "Approve deployment to production?",
      "timeoutMs": 3600000
    },
    "next": "deploy"
  }
}
```

**Notes:** The node returns `{ approvalToken, waiting: true, prompt }`. The `waiting: true` flag signals the `ExecutionOrchestrator` to pause. The workflow resumes only when `engine.resumeFromCheckpoint(executionId, checkpointId, approvalData)` is called externally (e.g., from a UI button or API endpoint).

---

## AI Nodes

> **Package:** `@f8synapse/nodes-ai`

### AiCompletionNode — type: `ai_completion`

Runs a single-shot prompt against any registered AI provider.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `provider` | `"openai" \| "anthropic" \| "gemini" \| "openrouter"` | Yes | AI provider to use |
| `prompt` | `string` | Yes | The user prompt |
| `model` | `string` | No | Model identifier (defaults to provider default: `gpt-4o-mini`, `claude-3-haiku-20240307`, `gemini-1.5-flash`) |
| `maxTokens` | `number` | No | Max tokens to generate (default: `1000`) |
| `temperature` | `number` | No | Sampling temperature 0–2 (default: `0.7`) |
| `systemPrompt` | `string` | No | System prompt prepended to the conversation |

**Output:** `{ content: string, usage: { prompt_tokens, completion_tokens, total_tokens }, model, provider }`

**Example:**

```json
{
  "summarize": {
    "id": "summarize",
    "type": "ai_completion",
    "config": {
      "provider": "anthropic",
      "model": "claude-3-haiku-20240307",
      "prompt": "Summarize this in one sentence: {{document}}",
      "systemPrompt": "You are a concise summarizer.",
      "maxTokens": 200,
      "temperature": 0.3
    },
    "next": "store-summary"
  }
}
```

---

### LlmNode — type: `llm`

LLM text completion with structured output support and automatic OpenRouter fallback. Preferred over `ai_completion` when you need JSON-structured responses or runtime fallback behavior.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `provider` | `"openai" \| "anthropic" \| "gemini" \| "openrouter"` | Yes | Primary AI provider |
| `message` | `string` | Yes | User message |
| `model` | `string` | No | Model identifier |
| `temperature` | `number` | No | 0–2 (default: `0.7`) |
| `maxTokens` | `number` | No | (default: `1000`) |
| `timeout` | `number` | No | Request timeout ms (default: `180000`) |
| `systemPrompt` | `string` | No | System prompt |
| `responseFormat` | `object` | No | Structured output schema. `{ type: "object", properties: { field: { type: "string" } } }` |
| `disableFallback` | `boolean` | No | Disable OpenRouter fallback (useful for testing) |

**Automatic fallback:** If the primary provider's API key is missing or returns a rate-limit / auth error, LlmNode automatically falls back to OpenRouter using an equivalent model. The result includes `fallback` metadata if this occurred.

**Example:**

```json
{
  "extract-fields": {
    "id": "extract-fields",
    "type": "llm",
    "config": {
      "provider": "openai",
      "message": "Extract name and email from: {{rawText}}",
      "responseFormat": {
        "type": "object",
        "properties": {
          "name":  { "type": "string" },
          "email": { "type": "string" }
        }
      }
    },
    "next": "save-contact"
  }
}
```

---

### AgentNode — type: `agent`

AI agent with tool-use loop. The agent iterates (LLM → tool calls → LLM) until it produces a final response or reaches `maxIterations`. Tool implementations run in an `isolated-vm` sandbox.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `provider` | `"openai" \| "anthropic" \| "gemini" \| "openrouter"` | Yes | AI provider |
| `instructions` | `string` | Yes | Task instructions for the agent |
| `tools` | `Tool[]` | Yes | At least one tool definition |
| `tools[].name` | `string` | Yes | Tool name |
| `tools[].description` | `string` | Yes | What the tool does |
| `tools[].schema` | `Record<string, any>` | No | JSON Schema for tool input |
| `tools[].implementation` | `string` | No | JavaScript code string run in isolated-vm sandbox. Has access to `input` variable. |
| `model` | `string` | No | Model identifier |
| `temperature` | `number` | No | 0–2 (default: `0.7`) |
| `maxTokens` | `number` | No | (default: `2000`) |
| `timeout` | `number` | No | Request timeout ms (default: `180000`) |
| `systemPrompt` | `string` | No | Additional system context |
| `maxIterations` | `number` | No | Max agent loop iterations (default: `5`) |
| `disableFallback` | `boolean` | No | Disable OpenRouter fallback |
| `sandboxMemoryMB` | `number` | No | isolated-vm memory limit for tool execution (default: `128`) |
| `sandboxTimeoutMs` | `number` | No | Tool sandbox timeout ms (default: `5000`) |

**Example:**

```json
{
  "run-agent": {
    "id": "run-agent",
    "type": "agent",
    "config": {
      "provider": "openai",
      "instructions": "Calculate the total price for the order items.",
      "tools": [
        {
          "name": "sum_prices",
          "description": "Sums an array of price numbers",
          "implementation": "return input.prices.reduce((s, p) => s + p, 0);"
        }
      ],
      "maxIterations": 3
    },
    "next": "use-agent-output"
  }
}
```

**Notes:** `isolated-vm` must be installed for tool sandbox execution (`npm install isolated-vm`). Access to `process`, `require`, `fs`, `eval`, `Function`, and other Node.js globals is blocked. The agent never falls back to `new Function()` — if `isolated-vm` is not installed, AgentNode throws a clear installation error.

---

### LangChainNode — type: `langchain`

Multi-mode LangChain integration. Supports `agent`, `simple_llm`, `tool_agent`, and `structured_output` operation types. Use `LlmNode` or `AgentNode` for simpler use cases; `LangChainNode` is the escape hatch for advanced LangChain patterns.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `type` | `"agent" \| "simple_llm" \| "tool_agent" \| "structured_output"` | Yes | LangChain operation type |
| `provider` | `"openai" \| "anthropic" \| "gemini"` | Yes | AI provider (OpenRouter not supported in LangChainNode) |
| `message` | `string` | Yes | User message |
| `model` | `string` | No | Model identifier |
| `temperature` | `number` | No | 0–2 |
| `maxTokens` | `number` | No | |
| `systemPrompt` | `string` | No | |
| `tools` | `Tool[]` | No | For `agent` and `tool_agent` types |
| `responseFormat` | `object` | No | For `structured_output` type |
| `maxIterations` | `number` | No | For `agent` type |

**Example:**

```json
{
  "langchain-agent": {
    "id": "langchain-agent",
    "type": "langchain",
    "config": {
      "type": "simple_llm",
      "provider": "openai",
      "message": "Translate to French: {{text}}"
    },
    "next": "use-translation"
  }
}
```

---

### VectorSearchNode — type: `vector_search`

Searches a Pinecone vector index for semantically similar content. Automatically generates embeddings using OpenAI. Ideal for RAG (Retrieval-Augmented Generation) workflows.

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `collection` | `string` | Yes | Pinecone index name |
| `query` | `string` | Yes | Query text to embed and search |
| `topK` | `number` | No | Number of results to return (default: `5`) |
| `namespace` | `string` | No | Pinecone namespace |
| `filter` | `Record<string, any>` | No | Metadata filter for results |
| `includeMetadata` | `boolean` | No | Include result metadata (default: `true`) |
| `includeValues` | `boolean` | No | Include embedding vectors in results (default: `false`) |
| `embeddingModel` | `string` | No | OpenAI embedding model (default: `"text-embedding-3-small"`) |

**Required tenant secrets:** `PINECONE_API_KEY`, `OPENAI_API_KEY`

**Output:** `{ results: [{ id, score, metadata, values }], query, topK, collection, namespace }`

**Example:**

```json
{
  "find-similar": {
    "id": "find-similar",
    "type": "vector_search",
    "config": {
      "collection": "product-embeddings",
      "query": "{{userQuery}}",
      "topK": 5,
      "filter": { "category": "electronics" }
    },
    "next": "build-rag-prompt"
  }
}
```

---

## MCP Nodes

### McpToolNode — type: `mcp_tool`

Calls a tool on a Model Context Protocol (MCP) server. The engine manages MCP server connections via `McpClientManager` on `TenantContext`. Tool names are prefixed `{serverName}__{toolName}` to prevent naming conflicts when connecting to multiple MCP servers.

**Package:** `@f8synapse/nodes-mcp`

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `serverName` | `string` | Yes | Pool key identifying the MCP server (e.g. `"filesystem"`) |
| `command` | `string` | Yes | Executable to spawn the MCP server process (e.g. `"npx"`) |
| `args` | `string[]` | Yes | Arguments for the subprocess (e.g. `["-y", "@modelcontextprotocol/server-filesystem", "/tmp"]`) |
| `env` | `Record<string, string>` | No | Environment variables for the MCP server subprocess |
| `toolName` | `string` | Yes | Prefixed tool name: `"serverName__rawToolName"` (e.g. `"filesystem__read_file"`) |
| `toolArgs` | `Record<string, unknown>` | No | Arguments to pass to the MCP tool |

**Example:**

```json
{
  "read-file": {
    "id": "read-file",
    "type": "mcp_tool",
    "config": {
      "serverName": "filesystem",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
      "toolName": "filesystem__read_file",
      "toolArgs": { "path": "/tmp/data.json" }
    },
    "next": "process-data"
  }
}
```

**Notes:** Requires `tenantContext.mcp` to be a `McpClientManager` instance. The engine manages subprocess lifecycle — connections are pooled per `serverName` and reused across workflow executions within the same tenant. Install: `npm install @f8synapse/nodes-mcp`.

---

## A2A Nodes

### A2AAgentNode — type: `a2a_agent`

Delegates a task to a remote A2A-compatible agent. Sends a text message to the agent's base URL and returns the agent's response as node output. Enables multi-agent orchestration without manual HTTP wiring.

**Package:** `@f8synapse/nodes-a2a`

**Config schema:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `agentBaseUrl` | `string` | Yes | Base URL of the remote A2A agent (e.g. `"https://agent.example.com"`) |
| `messageText` | `string` | Yes | Text message to send to the remote agent |

**Example:**

```json
{
  "ask-researcher": {
    "id": "ask-researcher",
    "type": "a2a_agent",
    "config": {
      "agentBaseUrl": "https://research-agent.example.com",
      "messageText": "Summarize the latest papers on transformer architectures"
    },
    "next": "format-results"
  }
}
```

**Notes:** Requires `tenantContext.a2a` to be an `A2AClientManager` instance. The A2A client fetches the remote agent's Agent Card for capability discovery before sending messages. SSRF protection validates `agentBaseUrl` before connection. Install: `npm install @f8synapse/nodes-a2a`.

---

## Resilience Config

Any node can include a `resilience` field to configure retry and circuit breaker behavior:

```json
{
  "my-node": {
    "id": "my-node",
    "type": "http_request",
    "config": { "url": "https://api.example.com/data" },
    "resilience": {
      "maxRetries": 3,
      "retryDelayMs": 1000,
      "backoffMultiplier": 2,
      "circuitBreaker": {
        "enabled": true,
        "failureThreshold": 5,
        "resetTimeoutMs": 60000
      }
    },
    "next": "process"
  }
}
```

## Error Routing

Use `onError` on any node to route to an error-handling node instead of failing the workflow:

```json
{
  "risky-step": {
    "id": "risky-step",
    "type": "http_request",
    "config": { "url": "https://api.example.com/data" },
    "onError": "handle-error",
    "next": "process"
  },
  "handle-error": {
    "id": "handle-error",
    "type": "log",
    "config": { "level": "error", "message": "Step failed: {{error}}" },
    "next": "done"
  }
}
```

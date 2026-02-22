# F8 Synapse Engine Examples

Nine runnable TypeScript examples covering the key F8 Synapse Engine use cases.
Each example is a self-contained file you can run from the repo root.

## Prerequisites

1. **Node.js v22+** and **pnpm** installed
2. Build the workspace:
   ```bash
   pnpm install
   pnpm build
   ```
3. Run examples using the local tsconfig so workspace packages resolve correctly:
   ```bash
   npx tsx --tsconfig examples/tsconfig.json examples/01-hello-world.ts
   ```

## Examples

| # | Name | Description | Run Command |
|---|------|-------------|-------------|
| 01 | [Hello World](./01-hello-world.ts) | Minimal workflow — single log node + end. Copy-paste and run in under a minute. | `npx tsx --tsconfig examples/tsconfig.json examples/01-hello-world.ts` |
| 02 | [HTTP Integration](./02-http-integration.ts) | Fetches JSON from a public API with `HttpRequestNode`, extracts a field with `DataTransformNode`. | `npx tsx --tsconfig examples/tsconfig.json examples/02-http-integration.ts` |
| 03 | [AI Generation](./03-ai-generation.ts) | Sends a prompt to OpenAI with `AiCompletionNode`. Requires `OPENAI_API_KEY`. Fails gracefully when no key is set. | `OPENAI_API_KEY=sk-... npx tsx --tsconfig examples/tsconfig.json examples/03-ai-generation.ts` |
| 04 | [Conditional Routing](./04-conditional-routing.ts) | Branches execution based on a score variable using `ConditionalNode`. True path goes to "pass", false path goes to "fail". | `npx tsx --tsconfig examples/tsconfig.json examples/04-conditional-routing.ts` |
| 05 | [Multi-Agent](./05-multi-agent.ts) | AI agent with a calculator tool using `AgentNode`. Tool code runs in an `isolated-vm` sandbox. Requires `OPENAI_API_KEY` and `isolated-vm`. | `OPENAI_API_KEY=sk-... npx tsx --tsconfig examples/tsconfig.json examples/05-multi-agent.ts` |
| 06 | [Parallel Execution](./06-parallel-execution.ts) | Runs three branches concurrently with `ParallelNode` (mode: `all`). Branches are isolated via `structuredClone` — no shared state. | `npx tsx --tsconfig examples/tsconfig.json examples/06-parallel-execution.ts` |
| 07 | [Checkpoint / Resume](./07-checkpoint-resume.ts) | Executes a workflow with checkpoints enabled, then resumes from a saved execution ID. Also demonstrates graceful error handling for missing checkpoints. | `npx tsx --tsconfig examples/tsconfig.json examples/07-checkpoint-resume.ts` |
| 08 | [Fluent Builder](./08-fluent-builder.ts) | Builds and executes a workflow using the `workflow()` fluent API from `@f8synapse/sdk`. No raw JSON needed. | `npx tsx --tsconfig examples/tsconfig.json examples/08-fluent-builder.ts` |
| 09 | [OTel Tracing](./09-otel-tracing.ts) | Initializes OpenTelemetry OTLP export and executes a traced workflow. Requires OTel peer dependencies. | `npx tsx --tsconfig examples/tsconfig.json examples/09-otel-tracing.ts` |

## API Keys

| Example | Environment Variable | Provider |
|---------|---------------------|---------|
| 03 — AI Generation | `OPENAI_API_KEY` | OpenAI (default) |
| 03 — AI Generation | `ANTHROPIC_API_KEY` | Anthropic (change `provider` field) |
| 03 — AI Generation | `GEMINI_API_KEY` | Google Gemini (change `provider` field) |
| 05 — Multi-Agent | `OPENAI_API_KEY` | OpenAI (default) |

Examples 03 and 05 fail gracefully (execution status `completed_with_errors`, not a crash) when no API key is available. All other examples run without any API keys.

## Optional Dependencies

- **isolated-vm** — required for `AgentNode` (Example 05). Tool implementations run in a secure sandbox.
  ```bash
  pnpm add isolated-vm
  ```

## Node Types Used

| Example | Nodes Used |
|---------|-----------|
| 01 | `log`, `end` |
| 02 | `http_request`, `data_transform`, `log`, `end` |
| 03 | `ai_completion`, `log`, `end` |
| 04 | `conditional`, `log`, `set`, `end` |
| 05 | `agent`, `log`, `end` |
| 06 | `parallel`, `set`, `log`, `end` |
| 07 | `set`, `log`, `end` + checkpoint/resume options |
| 08 | `set`, `log`, `end` (via builder) |
| 09 | `log`, `end` + OTel tracing |

## Further Reading

- [Getting Started Guide](../docs/getting-started.md) — step-by-step tutorial
- [Node Reference](../docs/node-reference.md) — all 25 node types with config schemas
- [Multi-Tenant Setup](../docs/multi-tenant-setup.md) — tenant isolation patterns
- [AI Provider Configuration](../docs/ai-provider-configuration.md) — provider setup and fallback chains
- [Advanced Features](../docs/advanced-features.md) — fluent builder, OpenTelemetry tracing, cron triggers, webhook triggers

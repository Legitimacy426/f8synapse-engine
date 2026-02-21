---
phase: 02-test-coverage-documentation
plan: 06
subsystem: examples
tags: [examples, documentation, runnable, workflows]
dependency_graph:
  requires: [02-05]
  provides: [examples-directory, runnable-workflow-examples]
  affects: [README.md, developer-experience]
tech_stack:
  added: []
  patterns:
    - tsx path resolution via tsconfig.json for monorepo examples
    - async main() pattern for tsx compatibility without top-level await issues
    - engine.getExecutionCheckpoints() for checkpoint/resume demonstration
key_files:
  created:
    - examples/01-hello-world.ts
    - examples/02-http-integration.ts
    - examples/03-ai-generation.ts
    - examples/04-conditional-routing.ts
    - examples/05-multi-agent.ts
    - examples/06-parallel-execution.ts
    - examples/07-checkpoint-resume.ts
    - examples/README.md
    - examples/tsconfig.json
  modified:
    - README.md
key_decisions:
  - "examples/tsconfig.json with path mappings resolves workspace packages for tsx without requiring a separate package.json or pnpm link step"
  - "07-checkpoint-resume uses engine.getExecutionCheckpoints(executionId) to get checkpoint IDs — resumeFromCheckpoint takes a checkpoint ID not an execution ID"
  - "All examples use async main() wrapper instead of top-level await to support tsx CJS mode"
metrics:
  duration_seconds: 960
  completed: 2026-02-21
  tasks_completed: 2
  files_created: 9
  files_modified: 1
---

# Phase 2 Plan 06: Runnable Example Workflows Summary

Seven self-contained TypeScript examples covering hello world, HTTP integration, AI generation, conditional routing, multi-agent tool use, parallel execution, and checkpoint/resume — all runnable from the repo root with `npx tsx --tsconfig examples/tsconfig.json examples/XX-name.ts`.

## What Was Built

### Task 1: Hello World, HTTP, AI, and Conditional Examples

**examples/01-hello-world.ts** — Single log node + end node workflow. Minimal viable example to verify engine setup. Runs in under a second with no external dependencies.

**examples/02-http-integration.ts** — `HttpRequestNode` fetches from `https://jsonplaceholder.typicode.com/todos/1` (a public API), then `DataTransformNode` processes the response. Includes a comment about SSRF protection blocking private IPs.

**examples/03-ai-generation.ts** — `AiCompletionNode` sends a haiku prompt to OpenAI (gpt-4o-mini). Uses `EnvSecretsAdapter` to read `OPENAI_API_KEY`. Includes `onError` routing so the workflow completes gracefully (status `completed_with_errors`) when no key is set — no crash.

**examples/04-conditional-routing.ts** — `ConditionalNode` evaluates `{{score}} >= 70`. True path sets outcome=PASS, false path sets outcome=FAIL. Both branches converge at a common end node. Score is easily changed to see different branches.

**examples/tsconfig.json** — Path mappings so `@f8synapse/engine`, `@f8synapse/nodes-core`, and `@f8synapse/nodes-ai` resolve to workspace source files via tsx without requiring `pnpm link` or separate `package.json`.

### Task 2: Multi-Agent, Parallel, Checkpoint Examples and Documentation

**examples/05-multi-agent.ts** — `AgentNode` with a calculator tool. Tool implementation string runs in `isolated-vm` sandbox. Includes notes about the `isolated-vm` peer dependency and fallback behavior. Routes errors gracefully via `onError`.

**examples/06-parallel-execution.ts** — `ParallelNode` with `branches: ['branch1Start', 'branch2Start', 'branch3Start']`, `mode: 'all'`, `mergeStrategy: 'merge'`. Three branches execute concurrently; merged results available after `fanOut` completes. Comment explains branch isolation via `structuredClone`.

**examples/07-checkpoint-resume.ts** — Full checkpoint/resume lifecycle:
1. Execute with `enableCheckpoints: true`
2. Call `engine.getExecutionCheckpoints(executionId)` to list saved checkpoints (one per node)
3. Resume using `resumeFromCheckpoint: checkpointId` (a checkpoint's `id`, not the execution's `id`)
4. Demonstrates graceful error handling for missing checkpoints

**examples/README.md** — Index table with all 7 examples, descriptions, run commands, API key notes, node type table, and links to documentation guides.

**README.md** — Added "Examples" section with a table linking to all 7 examples and `examples/README.md`.

## Verification Results

| Check | Result |
|-------|--------|
| `ls examples/` shows 7 .ts files + README.md | PASS |
| `npx tsx --tsconfig examples/tsconfig.json examples/01-hello-world.ts` runs successfully | PASS — "Hello, F8 Synapse!" logged, status: completed |
| `npx tsx ... examples/04-conditional-routing.ts` routes correctly | PASS — PASS branch taken for score=85, execution path correct |
| `npx tsx ... examples/06-parallel-execution.ts` runs all branches | PASS — status: completed, 3 nodes executed |
| `npx tsx ... examples/07-checkpoint-resume.ts` shows checkpoint/resume lifecycle | PASS — 4 checkpoints saved, resume succeeds, missing checkpoint error caught |
| examples/README.md lists all 7 examples | PASS |
| Root README.md links to examples/ | PASS |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Top-level await not supported by tsx in CJS mode**
- **Found during:** Task 1 (first run of 01-hello-world.ts)
- **Issue:** tsx v4 running in CJS mode (no `"type": "module"` in root package.json) does not support top-level await
- **Fix:** Wrapped all example execution code in `async function main()` with `.catch()` error handler
- **Files modified:** All 7 example files
- **Commit:** e841945 (applied before commit)

**2. [Rule 1 - Bug] Workspace packages not resolvable from examples/ directory**
- **Found during:** Task 1 (second run after async fix)
- **Issue:** `@f8synapse/engine` and `@f8synapse/nodes-core` not found — pnpm symlinks only exist within individual package node_modules, not at the repo root
- **Fix:** Created `examples/tsconfig.json` with path mappings pointing to workspace source files; tsx v4 uses tsconfig paths automatically
- **Files modified:** examples/tsconfig.json (created)
- **Commit:** e841945

**3. [Rule 1 - Bug] Checkpoint example used execution ID as checkpoint ID**
- **Found during:** Task 2 (first run of 07-checkpoint-resume.ts)
- **Issue:** `resumeFromCheckpoint` expects a checkpoint's `id` (UUID generated per checkpoint), not the execution's `id`. Original draft passed `initialExecution.id` which caused "Checkpoint not found" error
- **Fix:** Updated example to call `engine.getExecutionCheckpoints(executionId)` first, then use the returned checkpoint's `id` for resume. This also demonstrates the correct API for production use
- **Files modified:** examples/07-checkpoint-resume.ts (rewritten before commit)
- **Commit:** bf1c48e

## Self-Check: PASSED

All 9 created files exist. All 1 modified file confirmed updated.
Commits e841945 and bf1c48e verified in git log.

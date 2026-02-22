---
phase: 05-dx-ecosystem-publish
plan: "04"
subsystem: nodes-core/triggers
tags: [cron, scheduler, webhook, triggers, tdd, node-cron, express]
dependency_graph:
  requires:
    - packages/engine (IScheduler, IEventBus interfaces)
    - node-cron (^3.0.3 — cron job scheduling)
    - express (^4.21.2 — HTTP webhook server)
  provides:
    - NodeCronScheduler — IScheduler impl for time-based workflow triggers (TRG-01)
    - WebhookTriggerServer — HTTP POST webhook bridge to IEventBus (TRG-02)
  affects:
    - packages/nodes-core/src/index.ts (new trigger exports)
tech_stack:
  added:
    - node-cron@^3.0.3 (production dep)
    - express@^4.21.2 (production dep)
    - supertest@^7.0.0 (test tooling)
    - vitest@^4.0.18 (test runner for nodes-core)
    - @types/node-cron, @types/express, @types/supertest (type defs)
  patterns:
    - TDD (RED → GREEN → REFACTOR)
    - IScheduler port/adapter pattern (upsert semantics)
    - Express app as testable value (no bound port in tests)
    - Error boundary wrapping eventBus.publish (returns 500 not crash)
key_files:
  created:
    - packages/nodes-core/src/triggers/NodeCronScheduler.ts
    - packages/nodes-core/src/triggers/WebhookTriggerServer.ts
    - packages/nodes-core/src/__tests__/node-cron-scheduler.test.ts
    - packages/nodes-core/src/__tests__/webhook-trigger.test.ts
    - packages/nodes-core/vitest.config.ts
  modified:
    - packages/nodes-core/package.json (deps, test script)
    - packages/nodes-core/src/index.ts (trigger exports)
decisions:
  - NodeCronScheduler.destroy() added as cleanup method (stops all tasks on shutdown)
  - WebhookTriggerServer wraps eventBus.publish in try/catch — returns 500 on failure
  - WebhookTriggerServer.app exposed as public readonly for supertest access without port binding
  - express added as production dep (not peer) — trigger is a first-class nodes-core feature
metrics:
  duration: 144s
  completed: 2026-02-22
  tasks: 2
  files: 7
---

# Phase 05 Plan 04: Cron + Webhook Trigger Implementations Summary

NodeCronScheduler (IScheduler via node-cron) and WebhookTriggerServer (Express POST → IEventBus) implemented with full TDD coverage, enabling time-based and event-based workflow triggering from @f8synapse/nodes-core.

## What Was Built

**NodeCronScheduler** implements the `IScheduler` interface from `@f8synapse/engine` using `node-cron` as the backing scheduler. Supports:
- `schedule(jobId, cronExpression, handler)` — registers a recurring cron job
- `cancel(jobId)` — idempotent stop + remove
- Upsert semantics — re-scheduling the same `jobId` stops the previous task first
- `destroy()` — stops all running tasks (shutdown cleanup)

**WebhookTriggerServer** accepts HTTP POST requests at `/webhook/:workflowId` and publishes them to an `IEventBus` instance:
- POST returns 202 Accepted with `{ accepted: true, workflowId }`
- Non-POST methods return 405 Method Not Allowed
- `eventBus.publish` failures return 500 with error message
- `app` property exposed for supertest testing without binding a real port

Both classes exported from `@f8synapse/nodes-core` public API.

## Task Execution

| Task | Description | Commit | Tests |
|------|-------------|--------|-------|
| 1 | NodeCronScheduler + node-cron setup | 43e298a | 7 pass |
| 2 | WebhookTriggerServer + exports | a65f81c | 6 pass |

**Total: 22 tests pass (3 suites including pre-existing wait-for-approval suite)**

## Deviations from Plan

None — plan executed exactly as written.

The plan specified both `express` and `supertest` as additions; both were added. The `destroy()` method was in the REFACTOR spec and implemented inline during GREEN phase.

## Self-Check

- [x] `packages/nodes-core/src/triggers/NodeCronScheduler.ts` — created
- [x] `packages/nodes-core/src/triggers/WebhookTriggerServer.ts` — created
- [x] `packages/nodes-core/src/__tests__/node-cron-scheduler.test.ts` — created
- [x] `packages/nodes-core/src/__tests__/webhook-trigger.test.ts` — created
- [x] `packages/nodes-core/vitest.config.ts` — created
- [x] Commit 43e298a — NodeCronScheduler feat
- [x] Commit a65f81c — WebhookTriggerServer feat

## Self-Check: PASSED

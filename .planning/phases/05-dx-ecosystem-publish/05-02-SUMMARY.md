---
phase: 05-dx-ecosystem-publish
plan: 02
subsystem: observability
tags: [opentelemetry, otel, tracing, otlp, gen_ai, distributed-tracing]

# Dependency graph
requires:
  - phase: 01-security-hardening-reliability
    provides: ObservabilityManager wired via factory hooks (Phase 01-05)
provides:
  - TracingManager using real OTel API (trace.getTracer + tracer.startSpan)
  - initializeOtlpTracing() helper for consumer-side NodeSDK initialization
  - gen_ai.* semantic convention attributes on AI node spans
  - OTel SDK as optional peer dep — engine never fails at import without SDK
affects: [consumers-integrating-observability, phase-05-dx-publish]

# Tech tracking
tech-stack:
  added:
    - "@opentelemetry/api: ^1.9.0 (hard dep — stable API surface)"
    - "@opentelemetry/sdk-node: ^0.212.0 (optional peer dep + devDep)"
    - "@opentelemetry/exporter-trace-otlp-proto: ^0.212.0 (optional peer dep + devDep)"
    - "@opentelemetry/resources: ^1.30.1 (optional peer dep + devDep)"
    - "@opentelemetry/semantic-conventions: ^1.39.0 (optional peer dep + devDep)"
  patterns:
    - "OTel API as hard dep, SDK as optional peer — engine loads without SDK, fails only when initializeOtlpTracing() called without peers"
    - "Module-level tracer via trace.getTracer() — noop until NodeSDK.start() registers a provider"
    - "context.with() for parent-child span linking — OTel standard context propagation"
    - "vi.hoisted() for mock variables accessed inside vi.mock() factory — avoids ReferenceError on hoisted mock"
    - "gen_ai.* attributes as string literals — constants are draft in semconv as of Feb 2026"

key-files:
  created:
    - packages/engine/src/observability/tracing/OtlpExporter.ts
    - packages/engine/src/__tests__/tracing-otel.test.ts
  modified:
    - packages/engine/src/observability/tracing/TracingManager.ts
    - packages/engine/src/index.ts
    - packages/engine/package.json

key-decisions:
  - "@opentelemetry/api is a hard dep (always installed); SDK packages are optional peers — mirrors OTel recommended pattern"
  - "Dynamic import() in initializeOtlpTracing() prevents engine from failing at import time when peer deps absent"
  - "Module-level const tracer = trace.getTracer() is the noop-safe pattern — no errors when SDK not registered"
  - "gen_ai.* attribute names used as string literals — SEMATTRS_GEN_AI_* constants are draft/experimental in semconv as of Feb 2026"
  - "Legacy ObservabilityManager API (finishSpan by spanId) preserved — backward compatible refactor"
  - "vi.hoisted() required for mock variables inside vi.mock() factory — vitest hoists mock declarations above imports"
  - "context.with() called synchronously; span captured via closure for parent-child OTel linking"

patterns-established:
  - "OTel API-only dep + optional SDK peers pattern: engine is always importable, SDK features optional"
  - "vi.hoisted() + vi.mock() pattern for mocking OTel API module in vitest tests"

requirements-completed: [OBS-02]

# Metrics
duration: 7min
completed: 2026-02-22
---

# Phase 5 Plan 02: OTel TracingManager Summary

**TracingManager refactored from hand-rolled span tracker to real OpenTelemetry API using trace.getTracer(), with OTLP export helper and gen_ai semantic convention attributes on AI spans**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-02-22T04:43:12Z
- **Completed:** 2026-02-22T04:50:36Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- TracingManager now uses `trace.getTracer('f8synapse-engine', '0.1.0')` from `@opentelemetry/api` — real OTel spans exported via OTLP when SDK is registered
- `initializeOtlpTracing(config)` helper dynamically imports OTel SDK peers and starts `NodeSDK` — consumers configure OTLP export for Datadog/Grafana/Honeycomb in one call
- AI node spans carry `gen_ai.system`, `gen_ai.request.model`, `gen_ai.operation.name` per OTel AI semantic conventions, plus `recordAITokenUsage()` for `gen_ai.usage.input_tokens`/`gen_ai.usage.output_tokens`
- Engine gracefully no-ops when no OTel SDK registered — zero import failures, zero errors
- 16 new tests in `tracing-otel.test.ts` covering all span lifecycle scenarios (total engine suite: 205 tests passing)

## Task Commits

Each task was committed atomically:

1. **Task 1: Add OTel dependencies and OtlpExporter helper** - `bc4aea7` (feat)
2. **Task 2: Refactor TracingManager to real OTel API + tests** - `10ed3f6` (feat)

**Plan metadata:** (docs commit below)

## Files Created/Modified

- `packages/engine/src/observability/tracing/OtlpExporter.ts` - `initializeOtlpTracing()` via dynamic import, exports `OtlpTracingConfig` interface
- `packages/engine/src/observability/tracing/TracingManager.ts` - Refactored to use `trace.getTracer()`, real OTel spans, gen_ai attributes, context propagation
- `packages/engine/src/__tests__/tracing-otel.test.ts` - 16 tests for span lifecycle, gen_ai attributes, noop behavior, stat tracking
- `packages/engine/src/index.ts` - Exports `initializeOtlpTracing` and `OtlpTracingConfig`
- `packages/engine/package.json` - Added `@opentelemetry/api` as hard dep, SDK packages as optional peer deps + devDeps

## Decisions Made

- `@opentelemetry/api` is a hard dependency (always installed); SDK packages are optional peers — mirrors the official OTel pattern where instrumentation libraries depend on the stable API, not the SDK
- `initializeOtlpTracing()` uses `dynamic import()` so the engine never fails at import time when peer deps are absent — only fails at call time with a clear error message and install command
- Module-level `const tracer = trace.getTracer()` is the noop-safe OTel pattern — the API returns a noop tracer when no SDK provider is registered; all span operations silently no-op
- `gen_ai.*` attribute names used as string literals — the `SEMATTRS_GEN_AI_*` constants are draft/experimental in `@opentelemetry/semantic-conventions` as of Feb 2026 (validated against the OTel AI semconv draft)
- Legacy `finishSpan(spanId, ...)` API preserved for `ObservabilityManager` — backward compatible refactor with no changes required to `ObservabilityManager.ts`
- `vi.hoisted()` required for mock variables used inside `vi.mock()` factory — vitest hoists mock declarations above imports, making regular variable declarations inaccessible

## Deviations from Plan

None — plan executed exactly as written. The overloaded method signatures (new `executionId`-based + legacy `parentSpan`-based) were added proactively to preserve the existing `ObservabilityManager` API while also supporting the new execution-id-scoped approach described in the plan.

## Issues Encountered

- **vitest `vi.mock()` + module-level variables:** The module-level `const tracer = trace.getTracer()` in `TracingManager.ts` runs at module import time, before `vi.spyOn(trace, 'getTracer')` could intercept it. Solution: use `vi.mock('@opentelemetry/api')` with `vi.hoisted()` to provide mock variables that are available when the factory runs. Required two test rewrites to arrive at the working pattern.

## User Setup Required

None — the OTel SDK and OTLP exporter are optional peer deps. Consumers opt in by calling `initializeOtlpTracing()` and installing the peer packages.

## Next Phase Readiness

- OBS-02 complete — real OTLP export is now possible for consumers
- `initializeOtlpTracing` exported from `@f8synapse/engine` and ready for documentation/examples
- TracingManager integration with ObservabilityManager preserved — no downstream changes needed

---
*Phase: 05-dx-ecosystem-publish*
*Completed: 2026-02-22*

/**
 * Example 09 — OpenTelemetry Tracing
 *
 * Initializes OpenTelemetry OTLP export and executes a traced workflow.
 * The engine emits spans for every node execution using gen_ai.* semantic attributes.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/09-otel-tracing.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 *
 *   OTel peer dependencies (install if you want real trace export):
 *     npm install @opentelemetry/sdk-node \
 *                 @opentelemetry/exporter-trace-otlp-proto \
 *                 @opentelemetry/resources \
 *                 @opentelemetry/semantic-conventions
 *
 *   This example targets a local OTLP collector on http://localhost:4318.
 *   Start one with: docker run -p 4318:4318 otel/opentelemetry-collector-dev
 *
 *   If OTel peer dependencies are not installed, the example logs a warning
 *   and continues without tracing — it does NOT crash.
 */

import { initializeOtlpTracing, createWorkflowEngine } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

// Create a tenant context — in production this is per-user/per-org
const tenantContext = { tenantId: 'otel-tracing-tenant' };

// Create the engine with all core nodes registered and in-memory storage
const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

// Simple workflow to trace: log a message and exit
const workflowDef = {
  version: 2 as const,
  name: 'otel-demo',
  start: 'greet',
  variables: {},
  nodes: {
    greet: {
      id: 'greet',
      type: 'log',
      config: { level: 'info', message: 'Executing traced workflow' },
      next: 'done',
    },
    done: {
      id: 'done',
      type: 'end',
      config: { success: true, output: { traced: true } },
    },
  },
};

async function main() {
  // Attempt to initialize OpenTelemetry with a local collector.
  // Gracefully continues without tracing if peer deps are not installed.
  let sdk: { shutdown(): Promise<void> } | null = null;

  try {
    sdk = await initializeOtlpTracing({
      endpoint: 'http://localhost:4318',
      serviceName: 'f8synapse-example',
      environment: 'development',
    });
    console.log('OpenTelemetry initialized — traces will be sent to http://localhost:4318');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('OpenTelemetry not available (continuing without tracing):', message);
    console.warn('Install peer deps: npm install @opentelemetry/sdk-node @opentelemetry/exporter-trace-otlp-proto @opentelemetry/resources @opentelemetry/semantic-conventions');
  }

  // Execute the workflow — spans are emitted automatically if OTel is initialized
  const result = await engine.executeWorkflow(workflowDef, {});

  console.log('Execution status:', result.status);
  console.log('Final output:', result.results['done']?.data ?? result.results);

  await engine.close();

  // Flush pending spans before exit
  if (sdk) {
    await sdk.shutdown();
    console.log('OpenTelemetry SDK shut down — all spans flushed');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

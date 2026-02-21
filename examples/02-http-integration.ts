/**
 * Example 02 — HTTP Integration
 *
 * Demonstrates fetching data from a public REST API using HttpRequestNode,
 * then extracting a field with DataTransformNode.
 *
 * SSRF protection is always enabled: requests to RFC 1918 / RFC 6598 private
 * IP ranges (e.g. 192.168.x.x, 10.x.x.x, 100.64.x.x) are blocked by default.
 * Use `allowedDomains` in the node config to restrict further.
 *
 * Run: npx tsx --tsconfig examples/tsconfig.json examples/02-http-integration.ts
 *
 * Prerequisites:
 *   pnpm install && pnpm build
 */

import { createWorkflowEngine, type WorkflowDefinition } from '@f8synapse/engine';
import { createConfiguredNodeRegistry } from '@f8synapse/nodes-core';

const tenantContext = { tenantId: 'http-integration-tenant' };

const engine = createWorkflowEngine(tenantContext, {
  nodeRegistry: createConfiguredNodeRegistry(),
  storage: { provider: 'memory' },
});

const workflow: WorkflowDefinition = {
  name: 'http-integration',
  version: '2.0',
  description: 'Fetches a TODO item from JSONPlaceholder and extracts the title',
  startNode: 'fetchTodo',
  nodes: {
    fetchTodo: {
      id: 'fetchTodo',
      type: 'http_request',
      config: {
        url: 'https://jsonplaceholder.typicode.com/todos/1',
        method: 'GET',
        timeout: 10000,
      },
      next: 'extractTitle',
    },
    extractTitle: {
      id: 'extractTitle',
      type: 'data_transform',
      config: {
        // The HttpRequestNode result is available via context.variables.last_result
        // passing null for data causes DataTransformNode to read from last_result
        data: null,
        operation: 'extract',
        // Extract the 'title' field from the HTTP response body
        fields: ['data'],
      },
      next: 'logTitle',
    },
    logTitle: {
      id: 'logTitle',
      type: 'log',
      config: {
        level: 'info',
        message: 'Fetched TODO from API',
      },
      next: 'done',
    },
    done: {
      id: 'done',
      type: 'end',
      config: { success: true },
    },
  },
};

async function main() {
  const result = await engine.executeWorkflow(workflow, {});

  console.log('Execution status:', result.status);
  console.log('HTTP response data:', JSON.stringify(result.results['fetchTodo']?.data?.data, null, 2));
  console.log('Extracted fields:', JSON.stringify(result.results['extractTitle']?.data, null, 2));

  await engine.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

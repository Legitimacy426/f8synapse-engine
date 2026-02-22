// IMPORTANT: This module runs as an MCP stdio server. NEVER use console.log() — it corrupts the JSON-RPC stream. Use console.error() for all logging.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import type { WorkflowEngine } from '@f8synapse/engine';
import type { WorkflowDefinition } from '@f8synapse/engine';

/**
 * Options for the MCP server adapter.
 */
export interface McpServerOptions {
  /** Server name reported to MCP clients */
  name?: string;
  /** Server version */
  version?: string;
}

/**
 * Starts an MCP server that exposes engine workflows as callable MCP tools.
 *
 * Each workflow in the `workflows` map is registered as an MCP tool. The tool
 * name is the workflow key. Input schemas are derived from `workflow.inputs`.
 *
 * Communicates via stdio (JSON-RPC). This function resolves when the transport
 * closes (i.e., when the MCP client disconnects or the process exits).
 *
 * @param engine - The WorkflowEngine instance used to execute workflows.
 * @param workflows - Map of workflow name to WorkflowDefinition.
 * @param options - Optional server name and version metadata.
 */
export async function startMcpServer(
  engine: WorkflowEngine,
  workflows: Record<string, WorkflowDefinition>,
  options?: McpServerOptions
): Promise<void> {
  const server = new McpServer({
    name: options?.name ?? 'f8synapse-engine',
    version: options?.version ?? '0.1.0',
  });

  for (const [workflowName, definition] of Object.entries(workflows)) {
    // Build Zod input schema from workflow input definitions
    const inputSchema: Record<string, z.ZodTypeAny> = {};

    if (definition.inputs) {
      for (const [inputName, inputDef] of Object.entries(definition.inputs)) {
        if (inputDef.required) {
          inputSchema[inputName] = z.string();
        } else {
          inputSchema[inputName] = z.string().optional();
        }
      }
    }

    server.registerTool(
      workflowName,
      {
        description: definition.description ?? `Run workflow: ${workflowName}`,
        inputSchema: inputSchema as Parameters<typeof server.registerTool>[1]['inputSchema'],
      },
      async (args) => {
        try {
          const result = await engine.executeWorkflow(
            definition,
            args as Record<string, unknown>
          );
          return {
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(result.results),
              },
            ],
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [
              {
                type: 'text' as const,
                text: `Error: ${message}`,
              },
            ],
            isError: true,
          };
        }
      }
    );
  }

  console.error(
    `f8synapse MCP server starting with ${Object.keys(workflows).length} workflows`
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

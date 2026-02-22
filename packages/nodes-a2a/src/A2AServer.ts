import express from 'express';
import { DefaultRequestHandler } from '@a2a-js/sdk/server';
import { agentCardHandler, jsonRpcHandler, restHandler, UserBuilder } from '@a2a-js/sdk/server/express';
import type { AgentCard } from '@a2a-js/sdk';
import type { TaskStore } from '@a2a-js/sdk/server';
import type { IExecutionStore } from '@f8synapse/engine';
import { StorageManagerTaskStore } from './StorageManagerTaskStore';
import { WorkflowAgentExecutor } from './WorkflowAgentExecutor';

/**
 * Options for starting an A2A-compatible Express server.
 */
export interface A2AServerOptions {
  /** Port to listen on */
  port: number;
  /** Agent Card describing this agent's capabilities and identity */
  agentCard: AgentCard;
  /** Minimal engine interface for executing workflows */
  engine: {
    executeWorkflow(workflow: unknown, inputs: Record<string, unknown>): Promise<unknown>;
  };
  /** Execution store used to persist A2A task state (durable across restarts) */
  executionStore: IExecutionStore;
  /** Override task store — primarily for testing (defaults to StorageManagerTaskStore) */
  taskStore?: TaskStore;
}

/**
 * Starts an A2A-compatible Express server.
 *
 * Sets up:
 * - Agent Card at both /.well-known/agent-card.json (A2A v0.3) and
 *   /.well-known/agent.json (A2A v0.2 backward compatibility)
 * - JSON-RPC transport at /a2a/jsonrpc
 * - REST transport at /a2a/rest
 *
 * Uses StorageManagerTaskStore by default for durable task state that
 * survives server restarts (A2A-04). Pass a custom taskStore to override
 * (e.g., InMemoryTaskStore for testing).
 *
 * @param options - Server configuration options
 */
export async function startA2AServer(options: A2AServerOptions): Promise<void> {
  const taskStore = options.taskStore ?? new StorageManagerTaskStore(options.executionStore);
  const executor = new WorkflowAgentExecutor(options.engine);
  const requestHandler = new DefaultRequestHandler(options.agentCard, taskStore, executor);

  const app = express();
  app.use(express.json());

  // Agent Card at both A2A v0.3 and v0.2 paths (A2A-01)
  app.get('/.well-known/agent-card.json', agentCardHandler({ agentCardProvider: requestHandler }));
  app.get('/.well-known/agent.json', agentCardHandler({ agentCardProvider: requestHandler }));

  // JSON-RPC transport (primary, A2A-02)
  app.use('/a2a/jsonrpc', jsonRpcHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }));

  // REST transport (alternative)
  app.use('/a2a/rest', restHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }));

  app.listen(options.port);
}

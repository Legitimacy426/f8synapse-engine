import express, { type Express } from 'express';
import type { IEventBus } from '@f8synapse/engine';

/**
 * Configuration options for WebhookTriggerServer.
 */
export interface WebhookTriggerOptions {
  /** IEventBus instance to publish webhook events to */
  eventBus: IEventBus;
  /** Optional port for the HTTP server (used by start()) */
  port?: number;
}

/**
 * HTTP server that accepts POST requests on /webhook/:workflowId
 * and publishes them to an IEventBus instance.
 *
 * Use the `app` property directly with supertest for testing,
 * or call `start()` to bind to a real port.
 *
 * Rejects all non-POST methods with 405.
 * Returns 500 if eventBus.publish throws.
 */
export class WebhookTriggerServer {
  /** Exposed Express app — use with supertest or http.createServer() */
  public readonly app: Express;
  private readonly eventBus: IEventBus;

  constructor(options: WebhookTriggerOptions) {
    this.eventBus = options.eventBus;
    this.app = express();
    this.app.use(express.json());
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Handle POST — accept the webhook, publish to eventBus
    this.app.post('/webhook/:workflowId', async (req, res) => {
      const { workflowId } = req.params;
      try {
        await this.eventBus.publish('webhook.triggered', {
          workflowId,
          payload: req.body ?? {},
        });
        res.status(202).json({ accepted: true, workflowId });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal error';
        res.status(500).json({ error: message });
      }
    });

    // Reject all other HTTP methods with 405
    this.app.all('/webhook/:workflowId', (_req, res) => {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
    });
  }

  /**
   * Starts the HTTP server on the given port.
   * @param port - Port to listen on (default: 3100)
   */
  async start(port: number = 3100): Promise<void> {
    return new Promise(resolve => {
      this.app.listen(port, () => resolve());
    });
  }
}

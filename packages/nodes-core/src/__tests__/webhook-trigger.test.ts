import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { IEventBus } from '@f8synapse/engine';
import { WebhookTriggerServer } from '../triggers/WebhookTriggerServer';

function createMockEventBus(publishImpl?: () => Promise<void>): IEventBus {
  return {
    publish: vi.fn().mockImplementation(publishImpl ?? (() => Promise.resolve())),
    subscribe: vi.fn().mockReturnValue(() => {}),
  };
}

describe('WebhookTriggerServer', () => {
  let mockEventBus: IEventBus;
  let server: WebhookTriggerServer;

  beforeEach(() => {
    vi.clearAllMocks();
    mockEventBus = createMockEventBus();
    server = new WebhookTriggerServer({ eventBus: mockEventBus });
  });

  describe('POST /webhook/:workflowId', () => {
    it('publishes to eventBus and returns 202 Accepted with JSON body', async () => {
      const response = await request(server.app)
        .post('/webhook/my-workflow')
        .send({ data: 'test' })
        .set('Content-Type', 'application/json');

      expect(response.status).toBe(202);
      expect(response.body).toEqual({ accepted: true, workflowId: 'my-workflow' });

      expect(mockEventBus.publish).toHaveBeenCalledOnce();
      expect(mockEventBus.publish).toHaveBeenCalledWith('webhook.triggered', {
        workflowId: 'my-workflow',
        payload: { data: 'test' },
      });
    });

    it('publishes with empty payload when body is empty', async () => {
      const response = await request(server.app)
        .post('/webhook/my-workflow')
        .set('Content-Type', 'application/json');

      expect(response.status).toBe(202);
      expect(mockEventBus.publish).toHaveBeenCalledWith('webhook.triggered', {
        workflowId: 'my-workflow',
        payload: {},
      });
    });

    it('returns 500 when eventBus.publish throws', async () => {
      const failingBus = createMockEventBus(() => Promise.reject(new Error('Bus unavailable')));
      const failServer = new WebhookTriggerServer({ eventBus: failingBus });

      const response = await request(failServer.app)
        .post('/webhook/my-workflow')
        .send({ data: 'test' })
        .set('Content-Type', 'application/json');

      expect(response.status).toBe(500);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('Non-POST methods', () => {
    it('responds 405 for GET /webhook/:workflowId', async () => {
      const response = await request(server.app).get('/webhook/my-workflow');

      expect(response.status).toBe(405);
      expect(response.body).toHaveProperty('error');
    });

    it('responds 405 for PUT /webhook/:workflowId', async () => {
      const response = await request(server.app).put('/webhook/my-workflow');

      expect(response.status).toBe(405);
    });

    it('responds 405 for DELETE /webhook/:workflowId', async () => {
      const response = await request(server.app).delete('/webhook/my-workflow');

      expect(response.status).toBe(405);
    });
  });
});

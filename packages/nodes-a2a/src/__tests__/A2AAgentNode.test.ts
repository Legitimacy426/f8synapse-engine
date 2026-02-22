import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mock A2AClientManager's ClientFactory to verify caching behaviour
// ---------------------------------------------------------------------------
const { mockClientInstance, MockClientFactory } = vi.hoisted(() => {
  const mockClientInstance = { sendMessage: vi.fn() };
  // Regular function keyword — arrow functions are not constructable with `new`
  const MockClientFactory = vi.fn().mockImplementation(function () {
    return { createFromUrl: vi.fn().mockResolvedValue(mockClientInstance) };
  });
  return { mockClientInstance, MockClientFactory };
});

vi.mock('@a2a-js/sdk/client', () => ({
  ClientFactory: MockClientFactory,
}));

// ---------------------------------------------------------------------------
// Import subjects under test AFTER mocks are registered
// ---------------------------------------------------------------------------
import { A2AAgentNode } from '../A2AAgentNode';
import { A2AClientManager } from '../A2AClientManager';
import { NodeRegistry } from '@f8synapse/engine';
import { registerA2ANodes } from '../index';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const noop = () => {};
const mockNodeContext = {
  workflowId: 'wf-1',
  nodeId: 'node-1',
  credentials: {},
  variables: {},
} as any;

const mockSendMessageResult = { task: { id: 'task-1', status: { state: 'completed' } } };

// ---------------------------------------------------------------------------
// A2AAgentNode tests
// ---------------------------------------------------------------------------
describe('A2AAgentNode', () => {
  let node: A2AAgentNode;

  beforeEach(() => {
    vi.clearAllMocks();
    node = new A2AAgentNode();
    // Re-apply sendMessage mock after clearAllMocks
    MockClientFactory.mockImplementation(function () {
      return { createFromUrl: vi.fn().mockResolvedValue(mockClientInstance) };
    });
    mockClientInstance.sendMessage.mockResolvedValue(mockSendMessageResult);
  });

  it('returns error NodeResult when tenantContext has no a2a field', async () => {
    const result = await node.execute(
      { agentBaseUrl: 'http://agent.example.com', messageText: 'hello' },
      mockNodeContext,
      { tenantId: 'test' }, // no a2a field
    );
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
    expect(typeof result.error).toBe('string');
  });

  it('returns error NodeResult when tenantContext is undefined', async () => {
    const result = await node.execute(
      { agentBaseUrl: 'http://agent.example.com', messageText: 'hello' },
      mockNodeContext,
      undefined,
    );
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('calls tenantContext.a2a.getClient with config agentBaseUrl', async () => {
    const mockGetClient = vi.fn().mockResolvedValue(mockClientInstance);
    const tenantContext = {
      tenantId: 'test',
      a2a: { getClient: mockGetClient, closeAll: vi.fn() },
    };
    await node.execute(
      { agentBaseUrl: 'http://agent.example.com', messageText: 'hello' },
      mockNodeContext,
      tenantContext,
    );
    expect(mockGetClient).toHaveBeenCalledWith('http://agent.example.com');
  });

  it('calls client.sendMessage with text message containing config messageText', async () => {
    const mockGetClient = vi.fn().mockResolvedValue(mockClientInstance);
    mockClientInstance.sendMessage.mockResolvedValue(mockSendMessageResult);
    const tenantContext = {
      tenantId: 'test',
      a2a: { getClient: mockGetClient, closeAll: vi.fn() },
    };
    await node.execute(
      { agentBaseUrl: 'http://agent.example.com', messageText: 'test message' },
      mockNodeContext,
      tenantContext,
    );
    expect(mockClientInstance.sendMessage).toHaveBeenCalledOnce();
    const [sendArgs] = mockClientInstance.sendMessage.mock.calls[0];
    expect(sendArgs.message.role).toBe('user');
    expect(sendArgs.message.parts).toBeDefined();
    const textPart = sendArgs.message.parts.find((p: any) => p.kind === 'text');
    expect(textPart).toBeDefined();
    expect(textPart.text).toBe('test message');
  });

  it('returns success NodeResult with response data', async () => {
    const mockGetClient = vi.fn().mockResolvedValue(mockClientInstance);
    mockClientInstance.sendMessage.mockResolvedValue(mockSendMessageResult);
    const tenantContext = {
      tenantId: 'test',
      a2a: { getClient: mockGetClient, closeAll: vi.fn() },
    };
    const result = await node.execute(
      { agentBaseUrl: 'http://agent.example.com', messageText: 'hello' },
      mockNodeContext,
      tenantContext,
    );
    expect(result.success).toBe(true);
    expect(result.data).toBe(mockSendMessageResult);
  });

  it('returns error NodeResult when sendMessage throws', async () => {
    const mockGetClient = vi.fn().mockResolvedValue(mockClientInstance);
    mockClientInstance.sendMessage.mockRejectedValue(new Error('Network error'));
    const tenantContext = {
      tenantId: 'test',
      a2a: { getClient: mockGetClient, closeAll: vi.fn() },
    };
    const result = await node.execute(
      { agentBaseUrl: 'http://agent.example.com', messageText: 'hello' },
      mockNodeContext,
      tenantContext,
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain('Network error');
  });
});

// ---------------------------------------------------------------------------
// A2AClientManager tests
// ---------------------------------------------------------------------------
describe('A2AClientManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Re-apply mocks after clear
    MockClientFactory.mockImplementation(function () {
      return { createFromUrl: vi.fn().mockResolvedValue(mockClientInstance) };
    });
  });

  it('caches clients by baseUrl — second call does not re-fetch Agent Card', async () => {
    const manager = new A2AClientManager();
    const client1 = await manager.getClient('http://agent.example.com');
    const client2 = await manager.getClient('http://agent.example.com');
    expect(client1).toBe(client2);
    // ClientFactory should have been constructed once, createFromUrl called once
    expect(MockClientFactory).toHaveBeenCalledOnce();
    const factoryInstance = MockClientFactory.mock.instances[0] as any;
    expect(factoryInstance.createFromUrl).toHaveBeenCalledOnce();
  });

  it('creates separate clients for different baseUrls', async () => {
    const manager = new A2AClientManager();
    await manager.getClient('http://agent-a.example.com');
    await manager.getClient('http://agent-b.example.com');
    // createFromUrl called twice (different URLs)
    const factoryInstance = MockClientFactory.mock.instances[0] as any;
    expect(factoryInstance.createFromUrl).toHaveBeenCalledTimes(2);
  });

  it('closeAll clears cache — subsequent getClient re-fetches Agent Card', async () => {
    const manager = new A2AClientManager();
    await manager.getClient('http://agent.example.com');
    await manager.closeAll();
    await manager.getClient('http://agent.example.com');
    // createFromUrl should have been called twice (before and after closeAll)
    const factoryInstance = MockClientFactory.mock.instances[0] as any;
    expect(factoryInstance.createFromUrl).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// registerA2ANodes tests
// ---------------------------------------------------------------------------
describe('registerA2ANodes', () => {
  it('registers a2a_agent type in NodeRegistry', () => {
    const registry = new NodeRegistry();
    registerA2ANodes(registry);
    expect(registry.has('a2a_agent')).toBe(true);
  });

  it('returns the registry for chaining', () => {
    const registry = new NodeRegistry();
    const result = registerA2ANodes(registry);
    expect(result).toBe(registry);
  });
});

void noop;

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mock @a2a-js/sdk/client to prevent real network calls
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
// Import subject under test AFTER mocks are registered
// ---------------------------------------------------------------------------
import { A2AClientManager } from '../A2AClientManager';

// ---------------------------------------------------------------------------
// SSRF Protection tests
// ---------------------------------------------------------------------------
describe('A2AClientManager SSRF protection', () => {
  let manager: A2AClientManager;

  beforeEach(() => {
    vi.clearAllMocks();
    // Re-apply factory mock after clearAllMocks
    MockClientFactory.mockImplementation(function () {
      return { createFromUrl: vi.fn().mockResolvedValue(mockClientInstance) };
    });
    manager = new A2AClientManager();
  });

  it('getClient rejects cloud metadata endpoint (169.254.169.254)', async () => {
    await expect(manager.getClient('http://169.254.169.254/agent')).rejects.toThrow(
      /SSRF protection/
    );
  });

  it('getClient rejects RFC 1918 private IP (10.x.x.x)', async () => {
    await expect(manager.getClient('http://10.0.0.1/agent')).rejects.toThrow(
      /SSRF protection/
    );
  });

  it('getClient rejects RFC 1918 private IP (192.168.x.x)', async () => {
    await expect(manager.getClient('http://192.168.1.1/agent')).rejects.toThrow(
      /SSRF protection/
    );
  });

  it('getClient rejects localhost', async () => {
    await expect(manager.getClient('http://127.0.0.1/agent')).rejects.toThrow(
      /SSRF protection/
    );
  });

  it('getClient allows legitimate public URL', async () => {
    await expect(manager.getClient('https://api.example.com/agent')).resolves.not.toThrow();
  });

  it('SSRF validation runs before cache check — private IP is blocked even after cache has entries', async () => {
    // Pre-populate cache with a legitimate public URL
    await manager.getClient('https://api.example.com/agent');

    // Now attempt a private IP — should still be blocked regardless of cache state
    await expect(manager.getClient('http://192.168.1.1/agent')).rejects.toThrow(
      /SSRF protection/
    );

    // Confirm the factory was only called once (for the public URL, not the blocked private IP)
    const factoryInstance = MockClientFactory.mock.instances[0] as any;
    expect(factoryInstance.createFromUrl).toHaveBeenCalledOnce();
    expect(factoryInstance.createFromUrl).toHaveBeenCalledWith('https://api.example.com/agent');
  });
});

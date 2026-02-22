import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock LangChain providers to prevent real API calls and module-level side effects.
// Must use regular function constructors (not arrow functions) so `new` works.
vi.mock('@langchain/openai', () => ({
  ChatOpenAI: vi.fn().mockImplementation(function () {
    return {
      invoke: vi.fn().mockResolvedValue({ content: 'mock response' }),
      bindTools: vi.fn().mockReturnThis(),
      withStructuredOutput: vi.fn().mockReturnThis(),
    };
  }),
}));

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(function () {
    return {
      invoke: vi.fn().mockResolvedValue({ content: 'mock response' }),
    };
  }),
}));

vi.mock('@langchain/google-genai', () => ({
  ChatGoogleGenerativeAI: vi.fn().mockImplementation(function () {
    return {
      invoke: vi.fn().mockResolvedValue({ content: 'mock response' }),
    };
  }),
}));

// Import nodes after mocks are set up
import { LlmNode } from '../nodes/ai/LlmNode.js';
import { AgentNode } from '../nodes/ai/AgentNode.js';
import { AiCompletionNode } from '../nodes/ai/AiCompletionNode.js';

// ---------------------------------------------------------------------------
// Helper: build a mock TenantContext with configurable rate limit behaviour
// ---------------------------------------------------------------------------

function makeTenantContext(options: {
  allowed?: boolean;
  maxPerMinute?: number;
  hasEngine?: boolean;
}) {
  const mockRlm = { checkLimit: vi.fn().mockReturnValue(options.allowed ?? true) };
  return {
    tenantId: 'test-tenant',
    rateLimits: { aiRequestsPerMinute: options.maxPerMinute ?? 10 },
    engine: options.hasEngine !== false ? { getRateLimitManager: () => mockRlm } : undefined,
    secretsAdapter: { getSecret: vi.fn().mockResolvedValue('fake-key') },
    providers: { getAiProvider: vi.fn() },
    _mockRlm: mockRlm,
  };
}

// Minimal NodeContext stub
const mockNodeContext = {
  executionId: 'exec-1',
  workflowId: 'wf-1',
  nodeId: 'node-1',
  variables: {},
  credentials: {},
};

// ---------------------------------------------------------------------------
// LlmNode
// ---------------------------------------------------------------------------

describe('LlmNode rate limit enforcement', () => {
  let node: LlmNode;

  beforeEach(() => {
    node = new LlmNode();
    vi.clearAllMocks();
  });

  it('returns rate limit error when limit exceeded', async () => {
    const ctx = makeTenantContext({ allowed: false, maxPerMinute: 10 });
    const config = { provider: 'openai', message: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Rate limit exceeded/);
    expect(ctx._mockRlm.checkLimit).toHaveBeenCalledWith('test-tenant', 10);
  });

  it('skips rate limiting when engine is not set', async () => {
    const ctx = makeTenantContext({ hasEngine: false, maxPerMinute: 10 });
    const config = { provider: 'openai', message: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    // Should NOT be a rate limit error (may succeed or fail for other reasons)
    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });

  it('skips rate limiting when aiRequestsPerMinute is not set', async () => {
    const ctx = {
      tenantId: 'test-tenant',
      // no rateLimits field
      secretsAdapter: { getSecret: vi.fn().mockResolvedValue('fake-key') },
      engine: { getRateLimitManager: vi.fn() },
    };
    const config = { provider: 'openai', message: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });

  it('skips rate limiting when tenantContext is undefined', async () => {
    const config = { provider: 'openai', message: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, undefined);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });
});

// ---------------------------------------------------------------------------
// AgentNode
// ---------------------------------------------------------------------------

describe('AgentNode rate limit enforcement', () => {
  let node: AgentNode;

  beforeEach(() => {
    node = new AgentNode();
    vi.clearAllMocks();
  });

  it('returns rate limit error when limit exceeded', async () => {
    const ctx = makeTenantContext({ allowed: false, maxPerMinute: 10 });
    const config = { provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'test', instructions: 'do something', tools: [{ name: 'calculator', description: 'calc' }] };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Rate limit exceeded/);
    expect(ctx._mockRlm.checkLimit).toHaveBeenCalledWith('test-tenant', 10);
  });

  it('skips rate limiting when engine is not set', async () => {
    const ctx = makeTenantContext({ hasEngine: false, maxPerMinute: 10 });
    const config = { provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'test', instructions: 'do something', tools: [{ name: 'calculator', description: 'calc' }] };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });

  it('skips rate limiting when aiRequestsPerMinute is not set', async () => {
    const ctx = {
      tenantId: 'test-tenant',
      // no rateLimits field
      secretsAdapter: { getSecret: vi.fn().mockResolvedValue('fake-key') },
      engine: { getRateLimitManager: vi.fn() },
    };
    const config = { provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'test', instructions: 'do something', tools: [{ name: 'calculator', description: 'calc' }] };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });

  it('skips rate limiting when tenantContext is undefined', async () => {
    const config = { provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'test', instructions: 'do something', tools: [{ name: 'calculator', description: 'calc' }] };

    const result = await node.execute(config, mockNodeContext as any, undefined);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });
});

// ---------------------------------------------------------------------------
// AiCompletionNode
// ---------------------------------------------------------------------------

describe('AiCompletionNode rate limit enforcement', () => {
  let node: AiCompletionNode;

  beforeEach(() => {
    node = new AiCompletionNode();
    vi.clearAllMocks();
  });

  it('returns rate limit error when limit exceeded', async () => {
    const ctx = makeTenantContext({ allowed: false, maxPerMinute: 10 });
    const config = { provider: 'openai', prompt: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Rate limit exceeded/);
    expect(ctx._mockRlm.checkLimit).toHaveBeenCalledWith('test-tenant', 10);
  });

  it('skips rate limiting when engine is not set', async () => {
    const ctx = makeTenantContext({ hasEngine: false, maxPerMinute: 10 });
    const config = { provider: 'openai', prompt: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });

  it('skips rate limiting when aiRequestsPerMinute is not set', async () => {
    const ctx = {
      tenantId: 'test-tenant',
      // no rateLimits field
      providers: { getAiProvider: vi.fn() },
      engine: { getRateLimitManager: vi.fn() },
    };
    const config = { provider: 'openai', prompt: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, ctx as any);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });

  it('skips rate limiting when tenantContext is undefined', async () => {
    const config = { provider: 'openai', prompt: 'test', model: 'gpt-4o-mini' };

    const result = await node.execute(config, mockNodeContext as any, undefined);

    expect(result.error ?? '').not.toMatch(/Rate limit exceeded/);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Hoisted mock factories — must be defined before vi.mock() calls
// ---------------------------------------------------------------------------
const {
  mockListen,
  mockUse,
  mockGet,
  mockApp,
  mockExpressJson,
  mockExpress,
  mockAgentCardMiddleware,
  mockJsonRpcMiddleware,
  mockRestMiddleware,
  mockAgentCardHandler,
  mockJsonRpcHandler,
  mockRestHandler,
  mockUserBuilder,
  mockRequestHandler,
  MockDefaultRequestHandler,
  MockStorageManagerTaskStore,
  mockExecutorInstance,
  MockWorkflowAgentExecutor,
} = vi.hoisted(() => {
  const mockListen = vi.fn();
  const mockUse = vi.fn();
  const mockGet = vi.fn();

  const mockApp = { use: mockUse, get: mockGet, listen: mockListen };

  const mockExpressJson = vi.fn().mockReturnValue('json-middleware');
  const mockExpress = vi.fn().mockReturnValue(mockApp) as any;
  mockExpress.json = mockExpressJson;

  const mockAgentCardMiddleware = vi.fn();
  const mockJsonRpcMiddleware = vi.fn();
  const mockRestMiddleware = vi.fn();

  const mockAgentCardHandler = vi.fn().mockReturnValue(mockAgentCardMiddleware);
  const mockJsonRpcHandler = vi.fn().mockReturnValue(mockJsonRpcMiddleware);
  const mockRestHandler = vi.fn().mockReturnValue(mockRestMiddleware);

  const mockUserBuilder = { noAuthentication: vi.fn() };

  const mockRequestHandler = { getAgentCard: vi.fn() };
  // Use regular function keyword — arrow functions are not constructable with `new`
  const MockDefaultRequestHandler = vi.fn().mockImplementation(function () { return mockRequestHandler; });

  const MockStorageManagerTaskStore = vi.fn().mockImplementation(function () { return { _tag: 'StorageManagerTaskStore' }; });

  const mockExecutorInstance = { execute: vi.fn() };
  // Use regular function keyword — arrow functions are not constructable with `new`
  const MockWorkflowAgentExecutor = vi.fn().mockImplementation(function () { return mockExecutorInstance; });

  return {
    mockListen,
    mockUse,
    mockGet,
    mockApp,
    mockExpressJson,
    mockExpress,
    mockAgentCardMiddleware,
    mockJsonRpcMiddleware,
    mockRestMiddleware,
    mockAgentCardHandler,
    mockJsonRpcHandler,
    mockRestHandler,
    mockUserBuilder,
    mockRequestHandler,
    MockDefaultRequestHandler,
    MockStorageManagerTaskStore,
    mockExecutorInstance,
    MockWorkflowAgentExecutor,
  };
});

// ---------------------------------------------------------------------------
// Module mocks (vi.mock is hoisted by vitest — factories run synchronously)
// ---------------------------------------------------------------------------
vi.mock('@a2a-js/sdk/server', () => ({
  DefaultRequestHandler: MockDefaultRequestHandler,
  InMemoryTaskStore: vi.fn(),
}));

vi.mock('@a2a-js/sdk/server/express', () => ({
  agentCardHandler: mockAgentCardHandler,
  jsonRpcHandler: mockJsonRpcHandler,
  restHandler: mockRestHandler,
  UserBuilder: mockUserBuilder,
}));

vi.mock('../StorageManagerTaskStore', () => ({
  StorageManagerTaskStore: MockStorageManagerTaskStore,
}));

vi.mock('../WorkflowAgentExecutor', () => ({
  WorkflowAgentExecutor: MockWorkflowAgentExecutor,
}));

vi.mock('express', () => ({
  default: mockExpress,
}));

// ---------------------------------------------------------------------------
// Import subject under test AFTER all mocks are registered
// ---------------------------------------------------------------------------
import { startA2AServer } from '../A2AServer';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------
const mockAgentCard = { name: 'Test Agent', description: 'test', url: 'http://localhost:3000' } as any;
const mockEngine = { executeWorkflow: vi.fn() };
const mockExecutionStore = { save: vi.fn(), load: vi.fn() } as any;

function makeOptions(overrides?: Partial<Parameters<typeof startA2AServer>[0]>) {
  return {
    port: 3000,
    agentCard: mockAgentCard,
    engine: mockEngine,
    executionStore: mockExecutionStore,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('A2AServer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Re-apply json mock after clearAllMocks wipes return values
    mockExpressJson.mockReturnValue('json-middleware');
    mockExpress.mockReturnValue(mockApp);
    mockExpress.json = mockExpressJson;
    MockDefaultRequestHandler.mockImplementation(function () { return mockRequestHandler; });
    MockStorageManagerTaskStore.mockImplementation(function () { return { _tag: 'StorageManagerTaskStore' }; });
    MockWorkflowAgentExecutor.mockImplementation(function () { return mockExecutorInstance; });
    mockAgentCardHandler.mockReturnValue(mockAgentCardMiddleware);
    mockJsonRpcHandler.mockReturnValue(mockJsonRpcMiddleware);
    mockRestHandler.mockReturnValue(mockRestMiddleware);
  });

  it('creates Express app with JSON middleware', async () => {
    await startA2AServer(makeOptions());
    expect(mockExpress).toHaveBeenCalledOnce();
    expect(mockUse).toHaveBeenCalledWith('json-middleware');
  });

  it('mounts agentCardHandler at /.well-known/agent-card.json', async () => {
    await startA2AServer(makeOptions());
    const getCallPaths = mockGet.mock.calls.map((args: unknown[]) => args[0]);
    expect(getCallPaths).toContain('/.well-known/agent-card.json');
  });

  it('mounts agentCardHandler at /.well-known/agent.json for backward compatibility', async () => {
    await startA2AServer(makeOptions());
    const getCallPaths = mockGet.mock.calls.map((args: unknown[]) => args[0]);
    expect(getCallPaths).toContain('/.well-known/agent.json');
  });

  it('mounts jsonRpcHandler at /a2a/jsonrpc', async () => {
    await startA2AServer(makeOptions());
    const useCallPaths = mockUse.mock.calls.map((args: unknown[]) => args[0]);
    expect(useCallPaths).toContain('/a2a/jsonrpc');
  });

  it('mounts restHandler at /a2a/rest', async () => {
    await startA2AServer(makeOptions());
    const useCallPaths = mockUse.mock.calls.map((args: unknown[]) => args[0]);
    expect(useCallPaths).toContain('/a2a/rest');
  });

  it('constructs DefaultRequestHandler with provided agentCard, taskStore, and executor', async () => {
    const customTaskStore = { save: vi.fn(), load: vi.fn() } as any;
    await startA2AServer(makeOptions({ taskStore: customTaskStore }));
    expect(MockDefaultRequestHandler).toHaveBeenCalledOnce();
    const [card, store, executor] = MockDefaultRequestHandler.mock.calls[0];
    expect(card).toBe(mockAgentCard);
    expect(store).toBe(customTaskStore);
    expect(executor).toBe(mockExecutorInstance);
  });

  it('calls app.listen with provided port', async () => {
    await startA2AServer(makeOptions({ port: 9999 }));
    expect(mockListen).toHaveBeenCalledWith(9999);
  });

  it('uses StorageManagerTaskStore when no custom taskStore provided', async () => {
    await startA2AServer(makeOptions());
    expect(MockStorageManagerTaskStore).toHaveBeenCalledOnce();
    expect(MockStorageManagerTaskStore).toHaveBeenCalledWith(mockExecutionStore);
    // DefaultRequestHandler should receive the StorageManagerTaskStore instance (not InMemoryTaskStore)
    const [, store] = MockDefaultRequestHandler.mock.calls[0];
    expect(store).toEqual({ _tag: 'StorageManagerTaskStore' });
  });

  it('uses custom taskStore when provided', async () => {
    const customTaskStore = { save: vi.fn(), load: vi.fn() } as any;
    await startA2AServer(makeOptions({ taskStore: customTaskStore }));
    // StorageManagerTaskStore should NOT be constructed when custom store provided
    expect(MockStorageManagerTaskStore).not.toHaveBeenCalled();
    const [, store] = MockDefaultRequestHandler.mock.calls[0];
    expect(store).toBe(customTaskStore);
  });
});

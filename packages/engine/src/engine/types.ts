export interface NodeConfig {
  id: string
  type: string
  name: string
  parameters: Record<string, any>
  next?: string | null
}

export interface WorkflowConfig {
  id: string
  name: string
  startNodeId: string
  nodes: Record<string, NodeConfig>
  context: Record<string, string>
}

export interface NodeData {
  data: Record<string, any>
  metadata: Record<string, any>
}

export interface ExecutionContext {
  workflowId: string
  nodeId: string
  credentials: Record<string, any>
  variables: Record<string, any>
}

// ============================================================================
// MULTI-TENANT ENGINE TYPES (Phase A)
// ============================================================================

/**
 * Secrets adapter interface for tenant-isolated secret management.
 *
 * Adapters receive tenant context at construction time (via TenantContext)
 * rather than per-call. This keeps secrets strictly scoped to the tenant
 * the adapter was constructed for — no cross-tenant lookups are possible.
 *
 * Abstracts away secret storage (environment variables, vaults, etc.)
 */
export interface ISecretsAdapter {
  /**
   * Retrieves a secret value for the tenant this adapter was constructed for.
   * @param key - Secret key to retrieve (e.g., "API_KEY")
   * @returns Promise resolving to secret value or null if not found
   */
  getSecret(key: string): Promise<string | null>;

  /**
   * Sets a secret value for the tenant this adapter was constructed for.
   * Optional — primarily for testing and writeable backends.
   * @param key - Secret key
   * @param value - Secret value
   */
  setSecret?(key: string, value: string): Promise<void>;

  /**
   * Lists all secret keys available for the tenant this adapter was constructed for.
   * Optional — for debugging and introspection.
   * @returns Promise resolving to array of unprefixed secret keys
   */
  listSecrets?(): Promise<string[]>;
}

/**
 * AI completion parameters for provider abstraction
 */
export interface AiCompletionParams {
  /** The prompt or messages to send */
  prompt: string | Array<{ role: string; content: string }>;
  /** Model identifier (e.g., "gpt-4", "claude-3-opus") */
  model: string;
  /** Maximum tokens to generate */
  maxTokens?: number;
  /** Temperature for randomness (0-1) */
  temperature?: number;
  /** Additional provider-specific options */
  options?: Record<string, any>;
}

/**
 * AI completion result from provider
 */
export interface AiCompletionResult {
  /** Generated completion text */
  text: string;
  /** Token usage information */
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  /** Raw response from provider (for debugging) */
  rawResponse?: any;
}

/**
 * AI provider adapter interface for service-agnostic AI calls
 */
export interface IAiProviderAdapter {
  /**
   * Performs an AI completion request
   * @param params - Completion parameters
   * @returns Promise resolving to completion result
   */
  complete(params: AiCompletionParams): Promise<AiCompletionResult>;

  /**
   * Gets the provider name (e.g., "openai", "anthropic", "gemini")
   */
  getName(): string;

  /**
   * Gets the default model for the provider
   */
  getDefaultModel(): string;
}

/**
 * Provider registry for managing AI provider adapters
 */
export interface IProviderRegistry {
  /**
   * Registers an AI provider adapter
   * @param providerId - Unique provider identifier
   * @param adapter - Provider adapter instance
   */
  register(providerId: string, adapter: IAiProviderAdapter): void;

  /**
   * Gets an AI provider adapter by ID
   * @param providerId - Provider identifier (defaults to first registered)
   * @returns Provider adapter instance
   * @throws Error if provider not found
   */
  getAiProvider(providerId?: string): IAiProviderAdapter;

  /**
   * Lists all registered provider IDs
   * @returns Array of provider identifiers
   */
  list(): string[];
}

/**
 * Storage adapter interface for tenant-isolated file operations
 * Abstracts local filesystem, S3, GCS, etc.
 */
export interface IStorageAdapter {
  /**
   * Reads a file for a specific tenant
   * @param tenantId - Tenant identifier
   * @param path - File path relative to tenant storage
   * @returns Promise resolving to file contents
   */
  readFile(tenantId: string, path: string): Promise<string>;

  /**
   * Writes a file for a specific tenant
   * @param tenantId - Tenant identifier
   * @param path - File path relative to tenant storage
   * @param content - File content to write
   */
  writeFile(tenantId: string, path: string, content: string): Promise<void>;

  /**
   * Checks if a file exists for a specific tenant
   * @param tenantId - Tenant identifier
   * @param path - File path relative to tenant storage
   */
  fileExists(tenantId: string, path: string): Promise<boolean>;

  /**
   * Deletes a file for a specific tenant
   * @param tenantId - Tenant identifier
   * @param path - File path relative to tenant storage
   */
  deleteFile(tenantId: string, path: string): Promise<void>;

  /**
   * Lists files in a directory for a specific tenant
   * @param tenantId - Tenant identifier
   * @param path - Directory path relative to tenant storage
   */
  listFiles(tenantId: string, path: string): Promise<string[]>;
}

/**
 * Minimal interface for MCP client pool — implemented by @f8synapse/nodes-mcp McpClientManager.
 *
 * Defined here (without any @modelcontextprotocol/sdk imports) so that TenantContext can carry
 * a typed `mcp` field without coupling the engine package to the MCP SDK.
 */
export interface IMcpClientManager {
  /**
   * Returns a connected MCP client for the named server, creating and caching
   * the connection on first call. Returns Promise<unknown> here because the engine
   * cannot reference the MCP SDK Client type — McpClientManager satisfies this
   * with Promise<Client> which is assignable to Promise<unknown>.
   */
  getClient(serverName: string, params: { command: string; args: string[]; env?: Record<string, string> }): Promise<unknown>;

  /**
   * Returns prefixed tool names (serverName__toolName) for a connected server.
   */
  listPrefixedTools(serverName: string): string[];

  /**
   * Closes all connected MCP clients and clears the pool.
   */
  closeAll(): Promise<void>;
}

/**
 * A2A client pool for outbound A2A delegation (provided by @f8synapse/nodes-a2a).
 *
 * Defined here (without any @a2a-js/sdk imports) so that TenantContext can carry
 * a typed `a2a` field without coupling the engine package to the A2A SDK.
 * getClient() returns Promise<unknown> because the engine cannot reference A2A SDK
 * client types — the nodes-a2a implementation satisfies this with a concrete type.
 */
export interface IA2AClientManager {
  /**
   * Returns a connected A2A client for the given agent base URL, creating and
   * caching the connection on first call. Returns Promise<unknown> so the engine
   * package stays SDK-free.
   */
  getClient(baseUrl: string): Promise<unknown>;

  /**
   * Closes all connected A2A clients and clears the pool.
   */
  closeAll(): Promise<void>;
}

/**
 * Tenant context containing all tenant-specific adapters and configuration
 * This is the core object passed through the execution chain
 */
export interface TenantContext {
  /** Unique tenant identifier */
  tenantId: string;

  /** Secrets adapter for this tenant */
  secretsAdapter?: ISecretsAdapter;

  /** Provider registry for AI services */
  providers?: IProviderRegistry;

  /** Storage adapter for file operations */
  storage?: IStorageAdapter;

  /** HTTP adapter for network requests */
  http?: import('./adapters/http/fetch').IHttpAdapter;

  /** Optional tenant-specific metadata */
  metadata?: {
    /** Tenant display name */
    name?: string;
    /** Tenant tier/plan */
    tier?: string;
    /** Custom tenant properties */
    properties?: Record<string, unknown>;
  };

  /** Optional rate limiting configuration */
  rateLimits?: {
    /** Max requests per minute for AI providers */
    aiRequestsPerMinute?: number;
    /** Max concurrent workflow executions */
    maxConcurrentExecutions?: number;
  };

  /** Optional event bus for engine-to-app event routing */
  eventBus?: import('./interfaces/IEventBus').IEventBus;

  /** Reference to the WorkflowEngine instance (for subworkflows) */
  engine?: import('./WorkflowEngine').WorkflowEngine;

  /** Optional observability manager for security event emission */
  observability?: import('../observability/ObservabilityManager').ObservabilityManager;

  /** Optional MCP client pool for McpToolNode calls (provided by @f8synapse/nodes-mcp) */
  mcp?: IMcpClientManager;

  /** Optional A2A client pool for outbound A2A delegation (provided by @f8synapse/nodes-a2a) */
  a2a?: IA2AClientManager;

  /** Optional execution store for nodes that need durable persistence (e.g. audit trail) */
  store?: import('../types/persistence').IExecutionStore;
}

/**
 * Node execution context with tenant awareness
 * Extended version of ExecutionContext with tenant context
 */
export interface TenantAwareNodeContext extends ExecutionContext {
  /** Tenant context for adapter access */
  tenantContext: TenantContext;
}

export interface EngineFactoryConfig {
  storage?: import('../types/persistence').StorageConfig;
  /** Pre-constructed execution store. When provided, StorageManager is bypassed entirely. */
  store?: import('../types/persistence').IExecutionStore;
  /** Pre-configured NodeRegistry to use. If omitted, an empty registry is created. */
  nodeRegistry?: import('./NodeRegistry').NodeRegistry;
  customNodes?: Map<string, import('./NodeRegistry').INodeImplementation>;
  secrets?: {
    provider: 'memory' | 'env';
    initialData?: Record<string, string>;
  };
  /** Convex dependencies required when storage.provider is 'convex' */
  convexDeps?: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    client: any; // Must be `any`: ConvexHttpClient type requires the "convex" package which is not a dependency of this engine
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    api: any;    // Must be `any`: the generated API type is specific to the consuming app and cannot be imported here
  };
  /** Optional event bus for engine-to-app event routing */
  eventBus?: import('./interfaces/IEventBus').IEventBus;

  /** Optional observability manager to wire into execution hooks */
  observabilityManager?: import('../observability/ObservabilityManager').ObservabilityManager;
}

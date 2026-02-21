import { WorkflowEngine } from './WorkflowEngine';
import { NodeRegistry } from './NodeRegistry';
import { ExecutionOrchestrator, ExecutionHooks } from './ExecutionOrchestrator';
import { WorkflowValidator } from './WorkflowValidator';
import { StorageManager } from '../persistence/StorageManager';
import { TenantContext, EngineFactoryConfig } from './types';
import { InMemorySecretsAdapter } from './adapters/secrets/memory';
import { EnvSecretsAdapter } from './adapters/secrets/env';
import { FetchHttpAdapter } from './adapters/http/fetch';
import { logger } from '../utils/logger';

// Import providers
import { ProviderRegistry } from './providers/registry';
import { OpenAIAdapter } from './providers/openai';
import { AnthropicAdapter } from './providers/anthropic';
import { GeminiAdapter } from './providers/gemini';
import { OpenRouterAdapter } from './providers/openrouter';

/**
 * Creates a tenant-aware instance of the WorkflowEngine.
 * This factory is the designated entry point for creating engine instances.
 *
 * Nodes must be registered externally via config.nodeRegistry or config.customNodes.
 * Use packages/nodes-core (plan 03-03) to get a pre-configured registry with all
 * core node implementations.
 *
 * @param tenantContext - The context of the tenant for which to create the engine.
 * @param config - Optional configuration for the engine and its components.
 * @returns A fully configured, tenant-isolated WorkflowEngine instance.
 */
export function createWorkflowEngine(
  tenantContext: TenantContext,
  config: EngineFactoryConfig = {}
): WorkflowEngine {
  const { tenantId } = tenantContext;

  // 1. Create Tenant-Scoped Secrets Adapter
  let secretsAdapter = tenantContext.secretsAdapter;
  if (!secretsAdapter) {
    if (config.secrets?.provider === 'env') {
      secretsAdapter = new EnvSecretsAdapter(tenantContext);
    } else {
      const initialData = config.secrets?.initialData || {};
      secretsAdapter = new InMemorySecretsAdapter(tenantContext, initialData);
    }
    tenantContext.secretsAdapter = secretsAdapter;
  }

  // 2. Create Tenant-Scoped HTTP Adapter
  if (!tenantContext.http) {
    tenantContext.http = new FetchHttpAdapter();
  }

  // 3. Create and configure NodeRegistry
  // Use provided registry or create an empty one — consumer is responsible for node registration
  const nodeRegistry = config.nodeRegistry ?? new NodeRegistry();
  if (config.customNodes) {
    config.customNodes.forEach((impl, type) => nodeRegistry.registerByType(type, impl));
  }

  // 4. Create Tenant-Scoped ProviderRegistry
  if (!tenantContext.providers) {
    const registry = new ProviderRegistry();
    // Register default providers
    registry.register('openai', new OpenAIAdapter(tenantContext));
    registry.register('anthropic', new AnthropicAdapter(tenantContext));
    registry.register('gemini', new GeminiAdapter(tenantContext));
    registry.register('openrouter', new OpenRouterAdapter(tenantContext));
    tenantContext.providers = registry;
  }

  // 5. Create Tenant-Scoped StorageManager
  // If a pre-constructed store is provided, wrap it to bypass StorageManager factory logic.
  // Otherwise, use the standard storage config path (default: convex).
  let storageManager: StorageManager;
  if (config.store) {
    storageManager = StorageManager.fromStore(config.store);
  } else {
    const storageConfig = config.storage || { provider: 'memory' };
    if (!storageConfig.provider) {
      storageConfig.provider = 'memory';
    }
    storageManager = new StorageManager(tenantId, storageConfig, config.convexDeps);
  }

  // 6. Create Tenant-Scoped ExecutionOrchestrator
  // Wire ObservabilityManager into execution hooks when provided
  const observabilityManager = config.observabilityManager;
  let orchestratorHooks: ExecutionHooks | undefined;
  if (observabilityManager) {
    orchestratorHooks = {
      beforeNode: async (_workflow, execution, nodeId) => {
        const nodeDef = _workflow.nodes[nodeId];
        await observabilityManager.recordNodeStart(execution.id, nodeId, nodeDef?.type);
      },
      afterNode: async (_workflow, execution, nodeId) => {
        await observabilityManager.recordNodeComplete(execution.id, nodeId, execution.results[nodeId]);
      },
    };
    // Also expose observability on tenantContext so nodes can emit security events
    if (!tenantContext.observability) {
      tenantContext.observability = observabilityManager;
    }
  }

  const orchestrator = new ExecutionOrchestrator(nodeRegistry, undefined, tenantContext, orchestratorHooks);

  // 7. Create WorkflowValidator
  const validator = new WorkflowValidator(nodeRegistry, tenantId);

  // 8. Assemble and create the WorkflowEngine instance
  const engine = new WorkflowEngine({
    nodeRegistry,
    orchestrator,
    validator,
    storageManager,
    tenantContext,
  });

  // Assign engine to tenantContext for circular access (e.g. SubworkflowNode)
  tenantContext.engine = engine;

  // Thread optional event bus into tenant context for engine-to-app event routing
  if (config.eventBus && !tenantContext.eventBus) {
    tenantContext.eventBus = config.eventBus;
  }

  logger.info('WorkflowEngine created via factory', {
    tenantId,
    storageProvider: storageManager.getProvider(),
    customNodes: config.customNodes?.size || 0,
  });

  return engine;
}

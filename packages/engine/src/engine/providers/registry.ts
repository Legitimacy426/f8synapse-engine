import { IAiProviderAdapter, IProviderRegistry } from '../types';
import { logger } from '../../utils/logger';

/**
 * Provider registry for managing AI provider adapters
 * Implements a simple registry pattern with pluggable providers
 * 
 * @example
 * ```typescript
 * const registry = new ProviderRegistry();
 * registry.register('openai', new OpenAIAdapter(ctx));
 * registry.register('anthropic', new AnthropicAdapter(ctx));
 * 
 * const provider = registry.getAiProvider('openai');
 * const result = await provider.complete({ prompt: 'Hello', model: 'gpt-4' });
 * ```
 */
export class ProviderRegistry implements IProviderRegistry {
  private providers: Map<string, IAiProviderAdapter>;
  private defaultProviderId?: string;
  
  /**
   * Creates a new provider registry
   * @param defaultProviderId - Optional default provider ID
   */
  constructor(defaultProviderId?: string) {
    this.providers = new Map();
    this.defaultProviderId = defaultProviderId;
  }
  
  /**
   * Registers an AI provider adapter
   * 
   * @param providerId - Unique provider identifier
   * @param adapter - Provider adapter instance
   */
  register(providerId: string, adapter: IAiProviderAdapter): void {
    if (this.providers.has(providerId)) {
      logger.warn('Overwriting existing provider adapter', { providerId });
    }
    
    this.providers.set(providerId, adapter);
    
    // Set as default if it's the first provider and no default is set
    if (!this.defaultProviderId && this.providers.size === 1) {
      this.defaultProviderId = providerId;
    }
    
    logger.debug('Provider adapter registered', {
      providerId,
      providerName: adapter.getName(),
      isDefault: this.defaultProviderId === providerId
    });
  }
  
  /**
   * Gets an AI provider adapter by ID
   * If no ID is provided, returns the default provider
   * 
   * @param providerId - Provider identifier (defaults to first registered)
   * @returns Provider adapter instance
   * @throws Error if provider not found
   */
  getAiProvider(providerId?: string): IAiProviderAdapter {
    const targetId = providerId || this.defaultProviderId;
    
    if (!targetId) {
      throw new Error('No provider ID specified and no default provider set');
    }
    
    const adapter = this.providers.get(targetId);
    
    if (!adapter) {
      const available = Array.from(this.providers.keys()).join(', ');
      throw new Error(
        `Provider not found: ${targetId}. Available providers: ${available || 'none'}`
      );
    }
    
    return adapter;
  }
  
  /**
   * Lists all registered provider IDs
   * 
   * @returns Array of provider identifiers
   */
  list(): string[] {
    return Array.from(this.providers.keys());
  }
  
  /**
   * Checks if a provider is registered
   * 
   * @param providerId - Provider identifier to check
   * @returns True if provider is registered
   */
  has(providerId: string): boolean {
    return this.providers.has(providerId);
  }
  
  /**
   * Gets the default provider ID
   * 
   * @returns Default provider ID or undefined if not set
   */
  getDefaultProviderId(): string | undefined {
    return this.defaultProviderId;
  }
  
  /**
   * Sets the default provider ID
   * 
   * @param providerId - Provider ID to set as default
   * @throws Error if provider is not registered
   */
  setDefaultProviderId(providerId: string): void {
    if (!this.providers.has(providerId)) {
      throw new Error(`Cannot set default provider: ${providerId} is not registered`);
    }
    
    this.defaultProviderId = providerId;
    
    logger.debug('Default provider changed', { providerId });
  }
  
  /**
   * Unregisters a provider
   * 
   * @param providerId - Provider identifier to remove
   * @returns True if provider was removed
   */
  unregister(providerId: string): boolean {
    const removed = this.providers.delete(providerId);
    
    // Update default if we removed the default provider
    if (removed && this.defaultProviderId === providerId) {
      this.defaultProviderId = this.providers.keys().next().value;
      
      if (this.defaultProviderId) {
        logger.debug('Default provider auto-updated after removal', {
          oldProviderId: providerId,
          newProviderId: this.defaultProviderId
        });
      }
    }
    
    return removed;
  }
  
  /**
   * Gets registry statistics
   */
  getStats(): {
    totalProviders: number;
    defaultProvider?: string;
    providers: Array<{ id: string; name: string }>;
  } {
    const providers = Array.from(this.providers.entries()).map(([id, adapter]) => ({
      id,
      name: adapter.getName()
    }));
    
    return {
      totalProviders: this.providers.size,
      defaultProvider: this.defaultProviderId,
      providers
    };
  }
}

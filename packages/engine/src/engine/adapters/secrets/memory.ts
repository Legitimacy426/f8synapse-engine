import { ISecretsAdapter } from '../../types';
import { logger } from '../../../utils/logger';

/**
 * In-memory secrets adapter for testing and development
 * Stores secrets in memory with full tenant isolation
 * 
 * WARNING: For testing only. Do not use in production as secrets are not persisted
 * and will be lost when the process restarts.
 * 
 * @example
 * ```typescript
 * const adapter = new InMemorySecretsAdapter();
 * await adapter.setSecret('tenant1', 'API_KEY', 'secret-value');
 * const value = await adapter.getSecret('tenant1', 'API_KEY');
 * ```
 */
export class InMemorySecretsAdapter implements ISecretsAdapter {
  private secrets: Map<string, Map<string, string>>;
  
  /**
   * Creates a new in-memory secrets adapter
   * @param initialSecrets - Optional initial secrets to preload
   */
  constructor(initialSecrets?: Record<string, Record<string, string>>) {
    this.secrets = new Map();
    
    // Preload initial secrets if provided
    if (initialSecrets) {
      for (const [tenantId, tenantSecrets] of Object.entries(initialSecrets)) {
        const tenantMap = new Map(Object.entries(tenantSecrets));
        this.secrets.set(tenantId, tenantMap);
      }
      
      logger.debug('InMemorySecretsAdapter initialized with preloaded secrets', {
        tenantCount: Object.keys(initialSecrets).length,
        totalSecrets: Object.values(initialSecrets).reduce((sum, secrets) => sum + Object.keys(secrets).length, 0)
      });
    }
  }
  
  /**
   * Retrieves a secret for a specific tenant
   * 
   * @param tenantId - Tenant identifier
   * @param key - Secret key to retrieve
   * @returns Promise resolving to secret value or null if not found
   */
  async getSecret(tenantId: string, key: string): Promise<string | null> {
    const tenantSecrets = this.secrets.get(tenantId);
    
    if (!tenantSecrets) {
      logger.debug('No secrets found for tenant', { tenantId });
      return null;
    }
    
    const value = tenantSecrets.get(key);
    
    if (value) {
      logger.debug('Secret retrieved from memory', {
        tenantId,
        key,
        valueLength: value.length
      });
      return value;
    }
    
    logger.debug('Secret not found in tenant storage', { tenantId, key });
    return null;
  }
  
  /**
   * Sets a secret for a specific tenant
   * 
   * @param tenantId - Tenant identifier
   * @param key - Secret key
   * @param value - Secret value to store
   */
  async setSecret(tenantId: string, key: string, value: string): Promise<void> {
    let tenantSecrets = this.secrets.get(tenantId);
    
    if (!tenantSecrets) {
      tenantSecrets = new Map();
      this.secrets.set(tenantId, tenantSecrets);
    }
    
    tenantSecrets.set(key, value);
    
    logger.debug('Secret stored in memory', {
      tenantId,
      key,
      valueLength: value.length
    });
  }
  
  /**
   * Lists all secret keys for a tenant
   * 
   * @param tenantId - Tenant identifier
   * @returns Promise resolving to array of secret keys
   */
  async listSecrets(tenantId: string): Promise<string[]> {
    const tenantSecrets = this.secrets.get(tenantId);
    
    if (!tenantSecrets) {
      return [];
    }
    
    return Array.from(tenantSecrets.keys());
  }
  
  /**
   * Deletes a secret for a specific tenant
   * 
   * @param tenantId - Tenant identifier
   * @param key - Secret key to delete
   */
  async deleteSecret(tenantId: string, key: string): Promise<boolean> {
    const tenantSecrets = this.secrets.get(tenantId);
    
    if (!tenantSecrets) {
      return false;
    }
    
    const deleted = tenantSecrets.delete(key);
    
    if (deleted) {
      logger.debug('Secret deleted from memory', { tenantId, key });
    }
    
    return deleted;
  }
  
  /**
   * Clears all secrets for a specific tenant
   * 
   * @param tenantId - Tenant identifier
   */
  async clearTenant(tenantId: string): Promise<void> {
    const secretCount = this.secrets.get(tenantId)?.size || 0;
    this.secrets.delete(tenantId);
    
    logger.debug('All secrets cleared for tenant', { tenantId, secretCount });
  }
  
  /**
   * Clears all secrets for all tenants
   */
  async clearAll(): Promise<void> {
    const tenantCount = this.secrets.size;
    this.secrets.clear();
    
    logger.debug('All secrets cleared', { tenantCount });
  }
  
  /**
   * Gets statistics about stored secrets
   */
  getStats(): {
    tenantCount: number;
    totalSecrets: number;
    secretsByTenant: Record<string, number>;
  } {
    const secretsByTenant: Record<string, number> = {};
    let totalSecrets = 0;
    
    for (const [tenantId, tenantSecrets] of this.secrets.entries()) {
      const count = tenantSecrets.size;
      secretsByTenant[tenantId] = count;
      totalSecrets += count;
    }
    
    return {
      tenantCount: this.secrets.size,
      totalSecrets,
      secretsByTenant
    };
  }
}

/**
 * Creates a memory secrets adapter with common test secrets
 * Useful for testing multi-tenant scenarios
 */
export function createTestSecretsAdapter(): InMemorySecretsAdapter {
  return new InMemorySecretsAdapter({
    tenant1: {
      OPENAI_API_KEY: 'sk-test-tenant1-key',
      ANTHROPIC_API_KEY: 'sk-ant-test-tenant1-key',
      GEMINI_API_KEY: 'test-gemini-tenant1-key'
    },
    tenant2: {
      OPENAI_API_KEY: 'sk-test-tenant2-key',
      ANTHROPIC_API_KEY: 'sk-ant-test-tenant2-key',
      GEMINI_API_KEY: 'test-gemini-tenant2-key'
    }
  });
}

import { ISecretsAdapter, TenantContext } from '../../types';
import { logger } from '../../../utils/logger';

/**
 * In-memory secrets adapter for testing and development.
 *
 * Scoped to a single tenant at construction time via TenantContext.
 * Secrets are stored per-tenant using the tenant ID as an isolation key.
 *
 * WARNING: For testing only. Do not use in production as secrets are not persisted
 * and will be lost when the process restarts.
 *
 * @example
 * ```typescript
 * const adapter = new InMemorySecretsAdapter(tenantContext);
 * await adapter.setSecret('API_KEY', 'secret-value');
 * const value = await adapter.getSecret('API_KEY');
 * ```
 */
export class InMemorySecretsAdapter implements ISecretsAdapter {
  private secrets: Map<string, string>;
  private tenantId: string;

  /**
   * Creates a new in-memory secrets adapter for the given tenant.
   * @param tenantContext - Tenant context that scopes this adapter
   * @param initialSecrets - Optional initial secrets to preload for this tenant
   */
  constructor(tenantContext: TenantContext, initialSecrets?: Record<string, string>) {
    this.tenantId = tenantContext.tenantId;
    this.secrets = new Map();

    // Preload initial secrets if provided
    if (initialSecrets) {
      for (const [key, value] of Object.entries(initialSecrets)) {
        this.secrets.set(key, value);
      }

      logger.debug('InMemorySecretsAdapter initialized with preloaded secrets', {
        tenantId: this.tenantId,
        secretCount: Object.keys(initialSecrets).length,
      });
    }
  }

  /**
   * Retrieves a secret for this adapter's tenant.
   *
   * @param key - Secret key to retrieve
   * @returns Promise resolving to secret value or null if not found
   */
  async getSecret(key: string): Promise<string | null> {
    const value = this.secrets.get(key);

    if (value !== undefined) {
      logger.debug('Secret retrieved from memory', {
        tenantId: this.tenantId,
        key,
        valueLength: value.length,
      });
      return value;
    }

    logger.debug('Secret not found in tenant storage', { tenantId: this.tenantId, key });
    return null;
  }

  /**
   * Sets a secret for this adapter's tenant.
   *
   * @param key - Secret key
   * @param value - Secret value to store
   */
  async setSecret(key: string, value: string): Promise<void> {
    this.secrets.set(key, value);

    logger.debug('Secret stored in memory', {
      tenantId: this.tenantId,
      key,
      valueLength: value.length,
    });
  }

  /**
   * Lists all secret keys for this adapter's tenant.
   *
   * @returns Promise resolving to array of secret keys
   */
  async listSecrets(): Promise<string[]> {
    return Array.from(this.secrets.keys());
  }

  /**
   * Deletes a secret for this adapter's tenant.
   *
   * @param key - Secret key to delete
   * @returns true if the secret was deleted, false if it did not exist
   */
  async deleteSecret(key: string): Promise<boolean> {
    const deleted = this.secrets.delete(key);

    if (deleted) {
      logger.debug('Secret deleted from memory', { tenantId: this.tenantId, key });
    }

    return deleted;
  }

  /**
   * Clears all secrets for this adapter's tenant.
   */
  async clearAll(): Promise<void> {
    const secretCount = this.secrets.size;
    this.secrets.clear();

    logger.debug('All secrets cleared for tenant', { tenantId: this.tenantId, secretCount });
  }

  /**
   * Gets statistics about stored secrets.
   */
  getStats(): { tenantId: string; secretCount: number } {
    return {
      tenantId: this.tenantId,
      secretCount: this.secrets.size,
    };
  }
}

/**
 * Creates an in-memory secrets adapter with common test secrets for a tenant.
 * Useful for testing single-tenant scenarios.
 */
export function createTestSecretsAdapter(tenantContext: TenantContext): InMemorySecretsAdapter {
  return new InMemorySecretsAdapter(tenantContext, {
    OPENAI_API_KEY: 'sk-test-key',
    ANTHROPIC_API_KEY: 'sk-ant-test-key',
    GEMINI_API_KEY: 'test-gemini-key',
  });
}

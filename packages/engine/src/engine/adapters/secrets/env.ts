import { ISecretsAdapter, TenantContext } from '../../types';
import { logger } from '../../../utils/logger';

/**
 * Environment-based secrets adapter
 * Reads secrets from process.env, prioritizing tenant-specific variables.
 */
export class EnvSecretsAdapter implements ISecretsAdapter {
  private tenantContext: TenantContext;

  /**
   * Creates a new environment secrets adapter.
   * @param tenantContext - The context of the tenant.
   */
  constructor(tenantContext: TenantContext) {
    this.tenantContext = tenantContext;
  }

  /**
   * Retrieves a secret from environment variables.
   * It constructs a tenant-specific key (e.g., TENANT1_API_KEY) and falls back to a global key.
   *
   * @param key - The secret key to retrieve.
   * @returns A promise that resolves to the secret value or null if not found.
   */
  async getSecret(key: string): Promise<string | null> {
    const { tenantId } = this.tenantContext;
    const prefixedKey = `${tenantId.toUpperCase()}_${key}`;

    const tenantSecret = process.env[prefixedKey];
    if (tenantSecret) {
      logger.debug('Secret found with tenant prefix', { tenantId, key: prefixedKey });
      return tenantSecret;
    }

    const globalSecret = process.env[key];
    if (globalSecret) {
      logger.debug('Secret found without tenant prefix', { tenantId, key });
      return globalSecret;
    }

    logger.debug('Secret not found', { tenantId, key });
    return null;
  }

  /**
   * Lists all available secret keys for a tenant.
   * This is a simplified implementation for demonstration purposes.
   *
   * @returns A promise resolving to an array of secret keys.
   */
  async listSecrets(): Promise<string[]> {
    const { tenantId } = this.tenantContext;
    const keys = new Set<string>();
    const prefix = `${tenantId.toUpperCase()}_`;

    for (const key in process.env) {
      if (key.startsWith(prefix)) {
        keys.add(key.substring(prefix.length));
      } else {
        // In a real-world scenario, you might not want to expose all global env vars.
        // This is simplified for the example.
        keys.add(key);
      }
    }
    return Array.from(keys);
  }
}

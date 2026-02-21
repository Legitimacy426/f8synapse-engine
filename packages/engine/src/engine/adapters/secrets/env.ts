import { ISecretsAdapter, TenantContext } from '../../types';
import { logger } from '../../../utils/logger';

/**
 * Environment-based secrets adapter
 *
 * Reads secrets from process.env using strict tenant isolation.
 * Only variables prefixed with the tenant ID are accessible — there is
 * no global fallback, preventing cross-tenant secret leakage.
 *
 * Example: tenant "acme" requesting key "API_KEY" reads "ACME_API_KEY".
 * Tenant "beta" cannot read "ACME_API_KEY" through any code path.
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
   * Sanitizes a tenant ID for use as an environment variable prefix.
   *
   * - Converts to uppercase
   * - Replaces non-alphanumeric characters with underscores
   * - Validates the result is non-empty
   *
   * This prevents path traversal via tenant IDs like `../OTHER_TENANT`
   * or injection via special characters.
   *
   * @param tenantId - Raw tenant identifier
   * @returns Sanitized uppercase prefix safe for env var lookup
   * @throws Error if the sanitized result is empty
   */
  private sanitizeTenantId(tenantId: string): string {
    const sanitized = tenantId
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '_');

    if (!sanitized || sanitized.length === 0) {
      throw new Error(`Invalid tenant ID — sanitized result is empty: "${tenantId}"`);
    }

    return sanitized;
  }

  /**
   * Retrieves a secret from environment variables for this tenant only.
   *
   * Constructs a tenant-specific key (e.g., ACME_API_KEY) and performs
   * a strict lookup. There is no global fallback — if the prefixed key
   * is not set, null is returned regardless of whether a non-prefixed
   * version exists.
   *
   * @param key - The secret key to retrieve (e.g., "API_KEY")
   * @returns A promise that resolves to the secret value or null if not found.
   */
  async getSecret(key: string): Promise<string | null> {
    const { tenantId } = this.tenantContext;
    const sanitizedTenantId = this.sanitizeTenantId(tenantId);
    const prefixedKey = `${sanitizedTenantId}_${key}`;

    const secret = process.env[prefixedKey];
    if (secret) {
      logger.debug('Secret found for tenant', { tenantId, key: prefixedKey });
      return secret;
    }

    logger.debug('Secret not found for tenant', { tenantId, key: prefixedKey });
    return null;
  }

  /**
   * Lists all secret keys available for this tenant.
   *
   * Only returns keys that start with the tenant's prefix. Global
   * environment variables are never exposed.
   *
   * @returns A promise resolving to an array of unprefixed secret keys.
   */
  async listSecrets(): Promise<string[]> {
    const { tenantId } = this.tenantContext;
    const prefix = `${this.sanitizeTenantId(tenantId)}_`;
    const keys: string[] = [];

    for (const key of Object.keys(process.env)) {
      if (key.startsWith(prefix)) {
        keys.push(key.substring(prefix.length));
      }
    }

    return keys;
  }
}

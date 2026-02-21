import { ISecretsAdapter, TenantContext } from '../../types';

/**
 * Convex-backed secrets adapter for tenant-isolated secret management.
 *
 * Scoped to a single tenant at construction time via TenantContext.
 * Queries Convex using the stored tenant ID — no cross-tenant lookups possible.
 */
export class ConvexSecretsAdapter implements ISecretsAdapter {
  private tenantId: string;

  constructor(
    tenantContext: TenantContext,
    private client: any,     // ConvexHttpClient injected by the consuming app
    private accessKey: string,
    private api: any         // Generated API reference injected by the consuming app
  ) {
    this.tenantId = tenantContext.tenantId;
  }

  async getSecret(key: string): Promise<string | null> {
    try {
      // 1. Try to get by exact name using getSecret (secure public query)
      const result = await this.client.query(this.api.apiKeys.getSecret, {
        tenantId: this.tenantId,
        secretName: key,
        accessKey: this.accessKey
      });

      if (result) {
        return result.key;
      }

      // 2. Heuristic Lookups using getProviderKey (secure public query)
      if (key === 'OPENAI_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId: this.tenantId,
          provider: 'openai',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

       if (key === 'ANTHROPIC_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId: this.tenantId,
          provider: 'anthropic',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

      if (key === 'OPENROUTER_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId: this.tenantId,
          provider: 'openrouter',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

      if (key === 'GEMINI_API_KEY' || key === 'GOOGLE_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId: this.tenantId,
          provider: 'google',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

      return null;
    } catch (error) {
      console.error(`Error fetching secret ${key} for tenant ${this.tenantId}:`, error);
      return null;
    }
  }
}

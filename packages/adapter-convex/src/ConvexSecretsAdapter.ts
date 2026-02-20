import type { ISecretsAdapter } from '@f8synapse/engine';

export class ConvexSecretsAdapter implements ISecretsAdapter {
  constructor(
    private client: unknown,     // ConvexHttpClient injected by the consuming app
    private accessKey: string,
    private api: unknown         // Generated API reference injected by the consuming app
  ) {}

  async getSecret(tenantId: string, key: string): Promise<string | null> {
    try {
      const client = this.client as { query: (fn: unknown, args: unknown) => Promise<{ key: string } | null> };
      const api = this.api as {
        apiKeys: {
          getSecret: unknown;
          getProviderKey: unknown;
        };
      };

      // 1. Try to get by exact name using getSecret (secure public query)
      const result = await client.query(api.apiKeys.getSecret, {
        tenantId,
        secretName: key,
        accessKey: this.accessKey
      });

      if (result) {
        return result.key;
      }

      // 2. Heuristic Lookups using getProviderKey (secure public query)
      if (key === 'OPENAI_API_KEY') {
        const r = await client.query(api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'openai',
          accessKey: this.accessKey
        });
        if (r) return r.key;
      }

      if (key === 'ANTHROPIC_API_KEY') {
        const r = await client.query(api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'anthropic',
          accessKey: this.accessKey
        });
        if (r) return r.key;
      }

      if (key === 'OPENROUTER_API_KEY') {
        const r = await client.query(api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'openrouter',
          accessKey: this.accessKey
        });
        if (r) return r.key;
      }

      if (key === 'GEMINI_API_KEY' || key === 'GOOGLE_API_KEY') {
        const r = await client.query(api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'google',
          accessKey: this.accessKey
        });
        if (r) return r.key;
      }

      return null;
    } catch (error) {
      console.error(`Error fetching secret ${key} for tenant ${tenantId}:`, error);
      return null;
    }
  }
}

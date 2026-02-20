import { ISecretsAdapter } from '../../types';

export class ConvexSecretsAdapter implements ISecretsAdapter {
  constructor(
    private client: any,     // ConvexHttpClient injected by the consuming app
    private accessKey: string,
    private api: any         // Generated API reference injected by the consuming app
  ) {}

  async getSecret(tenantId: string, key: string): Promise<string | null> {
    try {
      // 1. Try to get by exact name using getSecret (secure public query)
      const result = await this.client.query(this.api.apiKeys.getSecret, {
        tenantId,
        secretName: key,
        accessKey: this.accessKey
      });
      
      if (result) {
        return result.key;
      }
      
      // 2. Heuristic Lookups using getProviderKey (secure public query)
      if (key === 'OPENAI_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'openai',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

       if (key === 'ANTHROPIC_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'anthropic',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

      if (key === 'OPENROUTER_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'openrouter',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

      if (key === 'GEMINI_API_KEY' || key === 'GOOGLE_API_KEY') {
        const result = await this.client.query(this.api.apiKeys.getProviderKey, {
          tenantId,
          provider: 'google',
          accessKey: this.accessKey
        });
        if (result) return result.key;
      }

      return null;
    } catch (error) {
      console.error(`Error fetching secret ${key} for tenant ${tenantId}:`, error);
      return null;
    }
  }
}

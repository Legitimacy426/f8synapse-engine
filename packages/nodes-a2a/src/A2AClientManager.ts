import { ClientFactory } from '@a2a-js/sdk/client';
import type { IA2AClientManager } from '@f8synapse/engine';
import { validateURL, SSRFError } from '@f8synapse/engine';

/**
 * Per-tenant A2A client pool implementing IA2AClientManager.
 *
 * Caches one client per agent base URL. On first getClient() call, uses
 * ClientFactory to fetch the Agent Card from /.well-known/agent-card.json
 * and establish a typed client. Subsequent calls return the cached client
 * without re-fetching the Agent Card.
 *
 * Each TenantContext should hold its own A2AClientManager instance.
 * Closing one tenant's manager does not affect other tenants.
 */
export class A2AClientManager implements IA2AClientManager {
  private readonly cache = new Map<string, unknown>();
  private readonly factory: InstanceType<typeof ClientFactory>;

  constructor() {
    this.factory = new ClientFactory();
  }

  /**
   * Returns a connected A2A client for the given agent base URL.
   *
   * On first call: uses ClientFactory.createFromUrl to fetch the Agent Card
   * and build a typed client, then caches the result.
   * On subsequent calls with the same URL: returns the cached client.
   *
   * Returns Promise<unknown> to keep the engine package SDK-free (IA2AClientManager
   * contract). The caller casts to any to invoke SDK methods.
   */
  async getClient(baseUrl: string): Promise<unknown> {
    // SSRF Protection — validate URL before any cache lookup or network access.
    // This guard MUST be first: validating after the cache check would allow
    // a previously-cached malicious URL to bypass validation.
    try {
      validateURL(baseUrl);
    } catch (err) {
      if (err instanceof SSRFError) {
        throw new Error(`A2A agent URL blocked by SSRF protection: ${err.message}`);
      }
      throw err;
    }

    const existing = this.cache.get(baseUrl);
    if (existing !== undefined) {
      return existing;
    }

    const client = await this.factory.createFromUrl(baseUrl);
    this.cache.set(baseUrl, client);
    return client;
  }

  /**
   * Clears the client cache.
   *
   * A2A SDK clients do not have an explicit close() method — dropping
   * references is sufficient. After closeAll(), the next getClient() call
   * for any URL will re-fetch the Agent Card.
   */
  async closeAll(): Promise<void> {
    this.cache.clear();
  }
}

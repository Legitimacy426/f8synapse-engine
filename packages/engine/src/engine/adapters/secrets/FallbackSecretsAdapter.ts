import { ISecretsAdapter, TenantContext } from '../../types';
import { logger } from '../../../utils/logger';

/**
 * Fallback event structure for tracking which adapter was used
 */
export interface SecretFallbackEvent {
  tenantId: string;
  secretKey: string;
  primaryAdapter: string;
  fallbackAdapter: string | null;
  usedAdapter: string;
  timestamp: Date;
  reason: 'not_found' | 'error';
}

/**
 * Callback type for fallback notifications
 */
export type FallbackNotificationCallback = (event: SecretFallbackEvent) => void;

/**
 * FallbackSecretsAdapter - Chains multiple secret adapters with fallback support.
 *
 * Each adapter in the chain must be pre-scoped to the same tenant (via TenantContext).
 * This adapter tries each in order until a secret is found.
 * It tracks and logs all fallback events for observability.
 *
 * Primary use case: Convex (publisher secrets) -> Environment (developer fallback)
 *
 * @example
 * ```typescript
 * const adapter = new FallbackSecretsAdapter(tenantContext, [
 *   { name: 'convex', adapter: new ConvexSecretsAdapter(tenantContext, client, key, api) },
 *   { name: 'environment', adapter: new EnvSecretsAdapter(tenantContext) }
 * ]);
 *
 * // Will try convex first, then environment — tenant-scoped throughout
 * const apiKey = await adapter.getSecret('OPENAI_API_KEY');
 * ```
 */
export class FallbackSecretsAdapter implements ISecretsAdapter {
  private adapters: Array<{ name: string; adapter: ISecretsAdapter }>;
  private tenantId: string;
  private fallbackEvents: SecretFallbackEvent[] = [];
  private notificationCallbacks: FallbackNotificationCallback[] = [];

  constructor(
    tenantContext: TenantContext,
    adapters: Array<{ name: string; adapter: ISecretsAdapter }>
  ) {
    this.tenantId = tenantContext.tenantId;
    this.adapters = adapters;

    if (adapters.length === 0) {
      throw new Error('FallbackSecretsAdapter requires at least one adapter');
    }

    logger.info('FallbackSecretsAdapter initialized', {
      tenantId: this.tenantId,
      adapterChain: adapters.map(a => a.name).join(' -> ')
    });
  }

  /**
   * Register a callback to be notified when fallback occurs
   */
  onFallback(callback: FallbackNotificationCallback): void {
    this.notificationCallbacks.push(callback);
  }

  /**
   * Get all fallback events that occurred during this adapter's lifetime
   */
  getFallbackEvents(): SecretFallbackEvent[] {
    return [...this.fallbackEvents];
  }

  /**
   * Check if any fallback was used for a specific key
   */
  wasFallbackUsed(secretKey?: string): boolean {
    if (secretKey) {
      return this.fallbackEvents.some(
        e => e.secretKey === secretKey && e.usedAdapter !== this.adapters[0].name
      );
    }
    return this.fallbackEvents.some(
      e => e.usedAdapter !== this.adapters[0].name
    );
  }

  /**
   * Get summary of fallback usage for logging/notifications
   */
  getFallbackSummary(): {
    totalRequests: number;
    fallbackCount: number;
    fallbackKeys: string[];
    byAdapter: Record<string, number>;
  } {
    const byAdapter: Record<string, number> = {};
    const fallbackKeys = new Set<string>();

    for (const event of this.fallbackEvents) {
      byAdapter[event.usedAdapter] = (byAdapter[event.usedAdapter] || 0) + 1;
      if (event.usedAdapter !== this.adapters[0].name) {
        fallbackKeys.add(event.secretKey);
      }
    }

    return {
      totalRequests: this.fallbackEvents.length,
      fallbackCount: this.fallbackEvents.filter(e => e.usedAdapter !== this.adapters[0].name).length,
      fallbackKeys: Array.from(fallbackKeys),
      byAdapter
    };
  }

  /**
   * Retrieves a secret, trying each adapter in order until found.
   * All adapters are pre-scoped to this adapter's tenant.
   */
  async getSecret(key: string): Promise<string | null> {
    const tenantId = this.tenantId;
    const primaryAdapter = this.adapters[0];
    let _usedAdapter: string | null = null;
    let fallbackReason: 'not_found' | 'error' = 'not_found';

    for (let i = 0; i < this.adapters.length; i++) {
      const { name, adapter } = this.adapters[i];

      try {
        const secret = await adapter.getSecret(key);

        if (secret) {
          _usedAdapter = name;

          // Log if we used a fallback
          if (i > 0) {
            logger.warn('Secret retrieved via fallback adapter', {
              tenantId,
              secretKey: key,
              primaryAdapter: primaryAdapter.name,
              fallbackAdapter: name,
              adapterIndex: i
            });
          } else {
            logger.debug('Secret retrieved from primary adapter', {
              tenantId,
              secretKey: key,
              adapter: name
            });
          }

          // Record the event
          this.recordFallbackEvent({
            tenantId,
            secretKey: key,
            primaryAdapter: primaryAdapter.name,
            fallbackAdapter: i > 0 ? name : null,
            usedAdapter: name,
            timestamp: new Date(),
            reason: fallbackReason
          });

          return secret;
        }

        // If primary didn't have it, log that we're trying fallback
        if (i === 0) {
          logger.debug('Secret not found in primary adapter, trying fallback', {
            tenantId,
            secretKey: key,
            primaryAdapter: name,
            nextAdapter: this.adapters[i + 1]?.name || 'none'
          });
        }

      } catch (error) {
        fallbackReason = 'error';
        logger.error(`Error retrieving secret from ${name}`, {
          tenantId,
          secretKey: key,
          error: error instanceof Error ? error.message : String(error)
        });

        // Continue to next adapter on error
        if (i < this.adapters.length - 1) {
          logger.info(`Falling back to next adapter after error`, {
            tenantId,
            secretKey: key,
            failedAdapter: name,
            nextAdapter: this.adapters[i + 1].name
          });
        }
      }
    }

    // Secret not found in any adapter
    logger.warn('Secret not found in any adapter', {
      tenantId,
      secretKey: key,
      adaptersChecked: this.adapters.map(a => a.name)
    });

    // Record the failed lookup
    this.recordFallbackEvent({
      tenantId,
      secretKey: key,
      primaryAdapter: primaryAdapter.name,
      fallbackAdapter: null,
      usedAdapter: 'none',
      timestamp: new Date(),
      reason: fallbackReason
    });

    return null;
  }

  /**
   * Sets a secret (delegates to first adapter that supports it).
   */
  async setSecret(key: string, value: string): Promise<void> {
    for (const { name, adapter } of this.adapters) {
      if (adapter.setSecret) {
        try {
          await adapter.setSecret(key, value);
          logger.debug('Secret set via adapter', { tenantId: this.tenantId, secretKey: key, adapter: name });
          return;
        } catch (error) {
          logger.error(`Error setting secret via ${name}`, {
            tenantId: this.tenantId,
            secretKey: key,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }
    throw new Error('No adapter supports setSecret operation');
  }

  /**
   * Lists secrets (aggregates from all adapters, deduplicating).
   */
  async listSecrets(): Promise<string[]> {
    const allKeys = new Set<string>();

    for (const { name, adapter } of this.adapters) {
      if (adapter.listSecrets) {
        try {
          const keys = await adapter.listSecrets();
          keys.forEach(k => allKeys.add(k));
        } catch (error) {
          logger.error(`Error listing secrets from ${name}`, {
            tenantId: this.tenantId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }

    return Array.from(allKeys);
  }

  /**
   * Record and notify about a fallback event
   */
  private recordFallbackEvent(event: SecretFallbackEvent): void {
    this.fallbackEvents.push(event);

    // Notify all registered callbacks
    if (event.fallbackAdapter) {
      for (const callback of this.notificationCallbacks) {
        try {
          callback(event);
        } catch (error) {
          logger.error('Error in fallback notification callback', {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    }
  }

  /**
   * Clear recorded fallback events (useful for testing)
   */
  clearFallbackEvents(): void {
    this.fallbackEvents = [];
  }
}

/**
 * Helper to create a standard Convex -> Environment fallback chain
 */
export function createConvexEnvFallbackAdapter(
  tenantContext: TenantContext,
  convexAdapter: ISecretsAdapter,
  envAdapter: ISecretsAdapter
): FallbackSecretsAdapter {
  return new FallbackSecretsAdapter(tenantContext, [
    { name: 'convex', adapter: convexAdapter },
    { name: 'environment', adapter: envAdapter }
  ]);
}

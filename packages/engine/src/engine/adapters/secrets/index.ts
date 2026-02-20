/**
 * Secrets Adapter Exports
 *
 * Provides unified access to all secrets adapter implementations.
 */

// Core adapters
export { ConvexSecretsAdapter } from './ConvexSecretsAdapter';
export { EnvSecretsAdapter } from './env';

// Fallback support
export {
  FallbackSecretsAdapter,
  createConvexEnvFallbackAdapter,
  type SecretFallbackEvent,
  type FallbackNotificationCallback
} from './FallbackSecretsAdapter';

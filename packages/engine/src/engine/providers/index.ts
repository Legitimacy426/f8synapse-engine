/**
 * AI Provider Exports
 *
 * Provides unified access to all AI provider implementations and utilities.
 */

// Provider implementations
export { OpenAIAdapter, createOpenAIAdapter } from './openai';
export { AnthropicAdapter, createAnthropicAdapter } from './anthropic';
export { GeminiAdapter, createGeminiAdapter } from './gemini';
export { OpenRouterAdapter, createOpenRouterAdapter } from './openrouter';

// Provider registry
export { ProviderRegistry } from './registry';

// Fallback support
export {
  FallbackAwareProvider,
  withOpenRouterFallback,
  wrapRegistryWithFallback,
  type ProviderFallbackEvent,
  type FallbackAwareCompletionResult,
  type FallbackConfig
} from './FallbackAwareProvider';

// Model mapping utilities
export {
  mapToOpenRouterModel,
  getModelInfo,
  getCheapestModel,
  detectProviderFromModel,
  getApiKeyName,
  MODEL_MAPPINGS,
  DEFAULT_FALLBACK_MODELS,
  type AIProvider,
  type ModelMapping
} from './openrouter-models';

/**
 * OpenRouter Model Mapping Utility
 *
 * Maps model names from various providers to their OpenRouter equivalents.
 * OpenRouter acts as a unified gateway to multiple AI providers.
 *
 * Model format on OpenRouter: "{provider}/{model-name}"
 * e.g., "openai/gpt-4", "anthropic/claude-3-opus"
 *
 * @see https://openrouter.ai/models
 */

/**
 * Provider identifier type
 */
export type AIProvider = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'mistral' | 'meta';

/**
 * Model mapping entry with metadata
 */
export interface ModelMapping {
  openRouterModel: string;
  originalProvider: AIProvider;
  capabilities: {
    chat: boolean;
    vision: boolean;
    functionCalling: boolean;
    streaming: boolean;
  };
  contextWindow: number;
  costTier: 'free' | 'low' | 'medium' | 'high' | 'premium';
}

/**
 * Comprehensive model mappings from native provider models to OpenRouter format
 */
export const MODEL_MAPPINGS: Record<string, ModelMapping> = {
  // OpenAI Models
  'gpt-4o': {
    openRouterModel: 'openai/gpt-4o',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 128000,
    costTier: 'high'
  },
  'gpt-4o-mini': {
    openRouterModel: 'openai/gpt-4o-mini',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 128000,
    costTier: 'low'
  },
  'gpt-4-turbo': {
    openRouterModel: 'openai/gpt-4-turbo',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 128000,
    costTier: 'high'
  },
  'gpt-4-turbo-preview': {
    openRouterModel: 'openai/gpt-4-turbo-preview',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 128000,
    costTier: 'high'
  },
  'gpt-4': {
    openRouterModel: 'openai/gpt-4',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 8192,
    costTier: 'high'
  },
  'gpt-4-32k': {
    openRouterModel: 'openai/gpt-4-32k',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 32768,
    costTier: 'premium'
  },
  'gpt-3.5-turbo': {
    openRouterModel: 'openai/gpt-3.5-turbo',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 16385,
    costTier: 'low'
  },
  'gpt-3.5-turbo-16k': {
    openRouterModel: 'openai/gpt-3.5-turbo-16k',
    originalProvider: 'openai',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 16385,
    costTier: 'low'
  },

  // Anthropic Models
  'claude-3-opus-20240229': {
    openRouterModel: 'anthropic/claude-3-opus',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'premium'
  },
  'claude-3-sonnet-20240229': {
    openRouterModel: 'anthropic/claude-3-sonnet',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'medium'
  },
  'claude-3-haiku-20240307': {
    openRouterModel: 'anthropic/claude-3-haiku',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'low'
  },
  'claude-3-5-sonnet-20240620': {
    openRouterModel: 'anthropic/claude-3.5-sonnet',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'medium'
  },
  'claude-3-5-sonnet-20241022': {
    openRouterModel: 'anthropic/claude-3.5-sonnet',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'medium'
  },
  // Short aliases for Anthropic
  'claude-3-opus': {
    openRouterModel: 'anthropic/claude-3-opus',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'premium'
  },
  'claude-3-sonnet': {
    openRouterModel: 'anthropic/claude-3-sonnet',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'medium'
  },
  'claude-3-haiku': {
    openRouterModel: 'anthropic/claude-3-haiku',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'low'
  },
  'claude-3.5-sonnet': {
    openRouterModel: 'anthropic/claude-3.5-sonnet',
    originalProvider: 'anthropic',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 200000,
    costTier: 'medium'
  },

  // Google Gemini Models
  'gemini-1.5-pro': {
    openRouterModel: 'google/gemini-pro-1.5',
    originalProvider: 'gemini',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 1000000,
    costTier: 'medium'
  },
  'gemini-1.5-flash': {
    openRouterModel: 'google/gemini-flash-1.5',
    originalProvider: 'gemini',
    capabilities: { chat: true, vision: true, functionCalling: true, streaming: true },
    contextWindow: 1000000,
    costTier: 'low'
  },
  'gemini-pro': {
    openRouterModel: 'google/gemini-pro',
    originalProvider: 'gemini',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 32768,
    costTier: 'low'
  },
  'gemini-pro-vision': {
    openRouterModel: 'google/gemini-pro-vision',
    originalProvider: 'gemini',
    capabilities: { chat: true, vision: true, functionCalling: false, streaming: true },
    contextWindow: 16384,
    costTier: 'low'
  },

  // Mistral Models (commonly used with OpenRouter)
  'mistral-large': {
    openRouterModel: 'mistralai/mistral-large',
    originalProvider: 'mistral',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 32768,
    costTier: 'medium'
  },
  'mistral-medium': {
    openRouterModel: 'mistralai/mistral-medium',
    originalProvider: 'mistral',
    capabilities: { chat: true, vision: false, functionCalling: false, streaming: true },
    contextWindow: 32768,
    costTier: 'low'
  },
  'mistral-small': {
    openRouterModel: 'mistralai/mistral-small',
    originalProvider: 'mistral',
    capabilities: { chat: true, vision: false, functionCalling: false, streaming: true },
    contextWindow: 32768,
    costTier: 'low'
  },
  'mixtral-8x7b': {
    openRouterModel: 'mistralai/mixtral-8x7b-instruct',
    originalProvider: 'mistral',
    capabilities: { chat: true, vision: false, functionCalling: false, streaming: true },
    contextWindow: 32768,
    costTier: 'low'
  },

  // Meta Llama Models
  'llama-3-70b': {
    openRouterModel: 'meta-llama/llama-3-70b-instruct',
    originalProvider: 'meta',
    capabilities: { chat: true, vision: false, functionCalling: false, streaming: true },
    contextWindow: 8192,
    costTier: 'low'
  },
  'llama-3-8b': {
    openRouterModel: 'meta-llama/llama-3-8b-instruct',
    originalProvider: 'meta',
    capabilities: { chat: true, vision: false, functionCalling: false, streaming: true },
    contextWindow: 8192,
    costTier: 'free'
  },
  'llama-3.1-405b': {
    openRouterModel: 'meta-llama/llama-3.1-405b-instruct',
    originalProvider: 'meta',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 131072,
    costTier: 'high'
  },
  'llama-3.1-70b': {
    openRouterModel: 'meta-llama/llama-3.1-70b-instruct',
    originalProvider: 'meta',
    capabilities: { chat: true, vision: false, functionCalling: true, streaming: true },
    contextWindow: 131072,
    costTier: 'low'
  },
  'llama-3.1-8b': {
    openRouterModel: 'meta-llama/llama-3.1-8b-instruct',
    originalProvider: 'meta',
    capabilities: { chat: true, vision: false, functionCalling: false, streaming: true },
    contextWindow: 131072,
    costTier: 'free'
  },
};

/**
 * Default fallback models by original provider (cheapest working option)
 */
export const DEFAULT_FALLBACK_MODELS: Record<AIProvider, string> = {
  openai: 'openai/gpt-4o-mini',
  anthropic: 'anthropic/claude-3-haiku',
  gemini: 'google/gemini-flash-1.5',
  openrouter: 'openai/gpt-4o-mini',
  mistral: 'mistralai/mistral-small',
  meta: 'meta-llama/llama-3.1-8b-instruct'
};

/**
 * Map a model name to its OpenRouter equivalent
 *
 * @param modelName - Original model name (e.g., "gpt-4o", "claude-3-opus")
 * @param originalProvider - The provider the model was intended for
 * @returns OpenRouter model identifier
 */
export function mapToOpenRouterModel(
  modelName: string,
  originalProvider?: AIProvider
): string {
  // If already in OpenRouter format (contains /), return as-is
  if (modelName.includes('/')) {
    return modelName;
  }

  // Look up in mappings
  const mapping = MODEL_MAPPINGS[modelName];
  if (mapping) {
    return mapping.openRouterModel;
  }

  // If we know the original provider, use their prefix
  if (originalProvider && originalProvider !== 'openrouter') {
    const providerPrefixes: Record<AIProvider, string> = {
      openai: 'openai',
      anthropic: 'anthropic',
      gemini: 'google',
      mistral: 'mistralai',
      meta: 'meta-llama',
      openrouter: ''
    };
    const prefix = providerPrefixes[originalProvider];
    if (prefix) {
      return `${prefix}/${modelName}`;
    }
  }

  // Default: assume OpenAI model format
  return `openai/${modelName}`;
}

/**
 * Get model metadata from OpenRouter model ID
 */
export function getModelInfo(modelName: string): ModelMapping | null {
  // Direct lookup
  if (MODEL_MAPPINGS[modelName]) {
    return MODEL_MAPPINGS[modelName];
  }

  // Search by OpenRouter model ID
  for (const [_, mapping] of Object.entries(MODEL_MAPPINGS)) {
    if (mapping.openRouterModel === modelName) {
      return mapping;
    }
  }

  return null;
}

/**
 * Get the cheapest equivalent model for a given provider
 */
export function getCheapestModel(provider: AIProvider): string {
  return DEFAULT_FALLBACK_MODELS[provider] || DEFAULT_FALLBACK_MODELS.openai;
}

/**
 * Detect the original provider from a model name
 */
export function detectProviderFromModel(modelName: string): AIProvider | null {
  // Check if already in OpenRouter format
  if (modelName.includes('/')) {
    const prefix = modelName.split('/')[0];
    const prefixToProvider: Record<string, AIProvider> = {
      'openai': 'openai',
      'anthropic': 'anthropic',
      'google': 'gemini',
      'mistralai': 'mistral',
      'meta-llama': 'meta'
    };
    return prefixToProvider[prefix] || null;
  }

  // Check in mappings
  const mapping = MODEL_MAPPINGS[modelName];
  if (mapping) {
    return mapping.originalProvider;
  }

  // Heuristic detection
  if (modelName.startsWith('gpt-') || modelName.includes('davinci') || modelName.includes('turbo')) {
    return 'openai';
  }
  if (modelName.startsWith('claude-')) {
    return 'anthropic';
  }
  if (modelName.startsWith('gemini-')) {
    return 'gemini';
  }
  if (modelName.startsWith('mistral') || modelName.startsWith('mixtral')) {
    return 'mistral';
  }
  if (modelName.startsWith('llama')) {
    return 'meta';
  }

  return null;
}

/**
 * Get API key name for a provider
 */
export function getApiKeyName(provider: AIProvider): string {
  const keyNames: Record<AIProvider, string> = {
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    gemini: 'GEMINI_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
    mistral: 'MISTRAL_API_KEY',
    meta: 'META_API_KEY'
  };
  return keyNames[provider] || `${provider.toUpperCase()}_API_KEY`;
}

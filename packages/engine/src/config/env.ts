import { z } from 'zod';
import { logger } from '../utils/logger';

/**
 * Validated environment type
 */
export interface Environment {
  NODE_ENV: 'development' | 'staging' | 'production';
  LOG_LEVEL: 'debug' | 'info' | 'warn' | 'error';
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  N8N_BASE_URL?: string;
  N8N_API_KEY?: string;
  VAULT_PROVIDER: 'environment' | 'aws' | 'hashicorp';
  VAULT_AWS_REGION?: string;
  VAULT_HASHICORP_ENDPOINT?: string;
  VAULT_HASHICORP_TOKEN?: string;
  MAX_WORKFLOW_TIMEOUT: number;
  MAX_WORKFLOW_SIZE: number;
  MAX_EXECUTION_HISTORY: number;
  ENABLE_VAULT_ENCRYPTION: boolean;
  ALLOWED_EXTERNAL_URLS?: string;
  RATE_LIMIT_REQUESTS: number;
  RATE_LIMIT_WINDOW: number;
  ENABLE_METRICS: boolean;
  METRICS_PORT: number;
  SENTRY_DSN?: string;
  TEST_MODE: boolean;
  TEST_TIMEOUT: number;
}

/**
 * Environment configuration schema
 */
const EnvSchema: z.ZodType<Environment> = z.object({
  // Core
  NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // AI & APIs
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_API_KEY: z.string().optional(),

  // n8n Configuration
  N8N_BASE_URL: z.string().url().optional().default('http://localhost:5678'),
  N8N_API_KEY: z.string().optional(),

  // Vault Configuration
  VAULT_PROVIDER: z.enum(['environment', 'aws', 'hashicorp']).default('environment'),
  VAULT_AWS_REGION: z.string().optional(),
  VAULT_HASHICORP_ENDPOINT: z.string().url().optional(),
  VAULT_HASHICORP_TOKEN: z.string().optional(),

  // Workflow Configuration
  MAX_WORKFLOW_TIMEOUT: z.coerce.number().int().positive().default(300000), // 5 minutes
  MAX_WORKFLOW_SIZE: z.coerce.number().int().positive().default(1048576), // 1MB
  MAX_EXECUTION_HISTORY: z.coerce.number().int().positive().default(1000),

  // Security
  ENABLE_VAULT_ENCRYPTION: z.coerce.boolean().default(true),
  ALLOWED_EXTERNAL_URLS: z.string().optional(), // comma-separated
  RATE_LIMIT_REQUESTS: z.coerce.number().int().positive().default(1000),
  RATE_LIMIT_WINDOW: z.coerce.number().int().positive().default(60000), // 1 minute

  // Monitoring & Observability
  ENABLE_METRICS: z.coerce.boolean().default(true),
  METRICS_PORT: z.coerce.number().int().positive().default(9090),
  SENTRY_DSN: z.string().url().optional(),

  // Testing
  TEST_MODE: z.coerce.boolean().default(false),
  TEST_TIMEOUT: z.coerce.number().int().positive().default(30000),
});

/**
 * Validated environment configuration
 */
let validatedEnv: Environment | null = null;

/**
 * Get and validate environment configuration
 */
export function getEnv(): Environment {
  if (validatedEnv) {
    return validatedEnv;
  }

  try {
    validatedEnv = EnvSchema.parse(process.env);
    logger.info('Environment configuration loaded and validated');
    return validatedEnv;
  } catch (err) {
    const error = err as z.ZodError;
    if (error instanceof z.ZodError) {
      const missingVars = error.issues
        .map((e) => `${e.path?.join('.') || 'unknown'}: ${e.message}`)
        .join('\n  ');
      const message = `Invalid environment configuration:\n  ${missingVars}`;
      logger.error(message);
      throw new Error(message);
    }
    throw err;
  }
}

/**
 * Check if we're in production
 */
export function isProduction(): boolean {
  return getEnv().NODE_ENV === 'production';
}

/**
 * Check if we're in development
 */
export function isDevelopment(): boolean {
  return getEnv().NODE_ENV === 'development';
}

/**
 * Get log level
 */
export function getLogLevel(): string {
  return getEnv().LOG_LEVEL;
}

/**
 * Get allowed external URLs
 */
export function getAllowedExternalUrls(): string[] {
  const urls = getEnv().ALLOWED_EXTERNAL_URLS;
  return urls ? urls.split(',').map((u) => u.trim()) : [];
}

/**
 * Validate URL against whitelist
 */
export function isUrlAllowed(url: string): boolean {
  const allowedUrls = getAllowedExternalUrls();

  if (allowedUrls.length === 0) {
    return true; // No restrictions if empty
  }

  return allowedUrls.some((allowed) => {
    try {
      const allowedPattern = new RegExp(`^${allowed.replace(/\*/g, '.*')}`);
      return allowedPattern.test(url);
    } catch {
      return false;
    }
  });
}

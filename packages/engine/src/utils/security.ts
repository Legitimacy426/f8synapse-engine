import { logger } from './logger';

/**
 * Sanitizes user input to prevent injection attacks
 */
export function sanitizeInput(input: string, maxLength: number = 10000): string {
  if (typeof input !== 'string') {
    throw new Error('Input must be a string');
  }

  // Check length
  if (input.length > maxLength) {
    throw new Error(`Input exceeds maximum length of ${maxLength} characters`);
  }

  // Remove potential XSS vectors
  const sanitized = input
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');

  return sanitized;
}

/**
 * Validates and sanitizes JSON input
 */
export function validateJSON(
  input: string,
  schema?: { maxSize?: number; maxDepth?: number }
): Record<string, any> {
  const maxSize = schema?.maxSize || 1048576; // 1MB
  const maxDepth = schema?.maxDepth || 20;

  if (typeof input !== 'string') {
    throw new Error('Input must be a string');
  }

  // Check size
  if (Buffer.byteLength(input, 'utf8') > maxSize) {
    throw new Error(`JSON input exceeds maximum size of ${maxSize} bytes`);
  }

  try {
    const parsed = JSON.parse(input);

    // Check depth
    if (getObjectDepth(parsed) > maxDepth) {
      throw new Error(`JSON depth exceeds maximum of ${maxDepth}`);
    }

    return parsed;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid JSON: ${error.message}`);
    }
    throw error;
  }
}

/**
 * Get maximum depth of nested object
 */
function getObjectDepth(obj: any, current = 1, max = 1): number {
  if (typeof obj !== 'object' || obj === null) {
    return max;
  }

  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const newMax = Math.max(max, current + 1);
      const depth = getObjectDepth(obj[key], current + 1, newMax);
      max = Math.max(max, depth);
    }
  }

  return max;
}

/**
 * Validates URL is safe and not a SSRF attempt
 */
export function validateURL(url: string): void {
  try {
    const parsed = new URL(url);

    // Block local/internal protocols
    const blockedProtocols = ['file://', 'data:', 'javascript:'];
    for (const blocked of blockedProtocols) {
      if (url.toLowerCase().startsWith(blocked)) {
        throw new Error(`URL protocol not allowed: ${blocked}`);
      }
    }

    // Block internal IPs
    const hostname = parsed.hostname;
    if (
      !hostname ||
      /^(localhost|127\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.|0\.0\.0\.0)/.test(hostname)
    ) {
      throw new Error(`Internal URL not allowed: ${hostname}`);
    }
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Invalid URL: ${error.message}`);
    }
    throw error;
  }
}

/**
 * Masks sensitive data in strings (API keys, tokens, passwords)
 */
export function maskSensitive(text: string): string {
  if (typeof text !== 'string') {
    return text;
  }

  return text
    .replace(/Bearer\s+[^\s]+/gi, 'Bearer ****')
    .replace(/api[_-]?key["\s:=]*[^\s"',}]+/gi, 'api_key: ****')
    .replace(/token["\s:=]*[^\s"',}]+/gi, 'token: ****')
    .replace(/password["\s:=]*[^\s"',}]+/gi, 'password: ****')
    .replace(/secret["\s:=]*[^\s"',}]+/gi, 'secret: ****')
    .replace(/access[_-]?key["\s:=]*[^\s"',}]+/gi, 'access_key: ****')
    .replace(/private[_-]?key["\s:=]*[^\s"',}]+/gi, 'private_key: ****');
}

/**
 * Rate limiter backed by persistent Convex counters.
 *
 * Replaces the previous in-memory Map implementation, which reset on every
 * serverless cold start. Convex-backed counters survive restarts and are
 * consistent across concurrent instances.
 *
 * Usage:
 *   const limiter = new RateLimiter(convexClient, api, 100, 60000);
 *   const result = await limiter.checkLimit('api:userId:endpoint');
 *   if (!result.allowed) { return 429; }
 */
export class RateLimiter {
  constructor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private convexClient: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    private api: any,
    private maxRequests: number = 100,
    private windowMs: number = 60000
  ) {}

  async checkLimit(identifier: string): Promise<{ allowed: boolean; remaining: number }> {
    return await this.convexClient.mutation(
      this.api.rateLimitCounters.checkAndIncrement,
      { identifier, maxRequests: this.maxRequests, windowMs: this.windowMs }
    );
  }
}

/**
 * Input validation error
 */
export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly field?: string
  ) {
    super(message);
    this.name = 'ValidationError';
    logger.warn(`Validation error: ${message}`, { field });
  }
}

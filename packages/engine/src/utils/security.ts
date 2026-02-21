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

// ============================================================================
// SSRF PROTECTION
// ============================================================================

/**
 * Structured error for SSRF (Server-Side Request Forgery) violations.
 *
 * Provides machine-readable fields for error handling and logging.
 */
export class SSRFError extends Error {
  constructor(
    message: string,
    /** The URL that was blocked */
    public readonly url: string,
    /** Machine-readable reason code */
    public readonly code:
      | 'invalid_url'
      | 'protocol_blocked'
      | 'localhost_blocked'
      | 'private_ip_blocked'
      | 'metadata_blocked'
      | 'domain_not_allowed'
  ) {
    super(message);
    this.name = 'SSRFError';
  }
}

/**
 * Checks if a hostname is a localhost variant.
 *
 * Matches:
 * - `localhost`
 * - `127.x.x.x` (IPv4 loopback)
 * - `[::1]` (IPv6 loopback)
 * - `::1` (IPv6 loopback without brackets)
 * - `0.0.0.0` (catch-all bind address)
 */
export function isLocalhost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost') return true;
  if (h === '0.0.0.0') return true;
  if (h === '::1' || h === '[::1]') return true;
  // 127.0.0.0/8 — entire /8 block is loopback
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  return false;
}

/**
 * Checks if a hostname resolves to a private IP range.
 *
 * Matches RFC 1918 private ranges and RFC 6598 Carrier-Grade NAT (CGN):
 * - `10.0.0.0/8`
 * - `172.16.0.0/12` (172.16.x.x – 172.31.x.x)
 * - `192.168.0.0/16`
 * - `100.64.0.0/10` (CGN — 100.64.x.x – 100.127.x.x)
 */
export function isPrivateIP(hostname: string): boolean {
  const h = hostname.toLowerCase();

  // 10.0.0.0/8
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;

  // 172.16.0.0/12 — 172.16.x.x through 172.31.x.x
  const m172 = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172) {
    const second = parseInt(m172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }

  // 192.168.0.0/16
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;

  // 100.64.0.0/10 (Carrier-Grade NAT — 100.64.x.x through 100.127.x.x)
  const mCgn = h.match(/^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (mCgn) {
    const second = parseInt(mCgn[1], 10);
    if (second >= 64 && second <= 127) return true;
  }

  return false;
}

/**
 * Checks if a hostname is a cloud metadata endpoint.
 *
 * Matches known metadata service endpoints:
 * - `169.254.169.254` — AWS Instance Metadata Service (IMDS) and others
 * - `169.254.170.2` — AWS ECS Task Metadata endpoint
 * - `metadata.google.internal` — GCP metadata server
 * - `fd00:ec2::254` — AWS IPv6 IMDS
 * - The entire `169.254.0.0/16` link-local range (RFC 3927)
 */
export function isMetadataEndpoint(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, ''); // strip IPv6 brackets

  // Specific well-known metadata IPs
  const metadataIPs = [
    '169.254.169.254', // AWS IMDS / Azure / others
    '169.254.170.2',   // AWS ECS Task Metadata
    'fd00:ec2::254',   // AWS IPv6 IMDS
  ];
  if (metadataIPs.includes(h)) return true;

  // GCP metadata hostname
  if (h === 'metadata.google.internal') return true;

  // Entire 169.254.0.0/16 link-local range (RFC 3927)
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(h)) return true;

  return false;
}

/**
 * Validates a URL for SSRF safety.
 *
 * Performs comprehensive checks before any outbound HTTP request:
 * 1. URL must be parseable
 * 2. Protocol must be http or https
 * 3. Hostname must not be localhost or loopback
 * 4. Hostname must not be in private IP ranges (RFC 1918, RFC 6598)
 * 5. Hostname must not be a cloud metadata endpoint or link-local address
 * 6. If an allowlist is provided, hostname must be in it
 *
 * @param url - The URL to validate
 * @param options.allowedDomains - Optional domain allowlist. If provided and non-empty,
 *   the hostname must exactly match or be a subdomain of one of these domains.
 * @throws {SSRFError} When the URL is blocked, with a descriptive message and reason code
 *
 * @example
 * validateURL('https://api.example.com/data'); // OK
 * validateURL('http://169.254.169.254/metadata'); // throws SSRFError: metadata_blocked
 * validateURL('http://192.168.1.1/admin');       // throws SSRFError: private_ip_blocked
 * validateURL('http://localhost:8080/api');       // throws SSRFError: localhost_blocked
 */
export function validateURL(url: string, options?: { allowedDomains?: string[] }): void {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw new SSRFError(`Invalid URL: ${url}`, url, 'invalid_url');
  }

  // 1. Protocol check — only allow http and https
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new SSRFError(
      `Blocked protocol: ${parsed.protocol} — only http and https are allowed`,
      url,
      'protocol_blocked'
    );
  }

  // Normalize hostname — strip IPv6 brackets for comparison
  const hostname = parsed.hostname.toLowerCase();

  // 2. Block localhost variants
  if (isLocalhost(hostname)) {
    throw new SSRFError(
      `Blocked localhost access: ${hostname} — outbound requests to localhost are not permitted`,
      url,
      'localhost_blocked'
    );
  }

  // 3. Block private IP ranges (RFC 1918 + RFC 6598 CGN)
  if (isPrivateIP(hostname)) {
    throw new SSRFError(
      `Blocked private IP: ${hostname} — outbound requests to private IP ranges are not permitted`,
      url,
      'private_ip_blocked'
    );
  }

  // 4. Block link-local (169.254.0.0/16) and cloud metadata endpoints
  if (isMetadataEndpoint(hostname)) {
    throw new SSRFError(
      `Blocked metadata endpoint: ${hostname} — access to cloud instance metadata is not permitted`,
      url,
      'metadata_blocked'
    );
  }

  // 5. Optional domain allowlist
  if (options?.allowedDomains && options.allowedDomains.length > 0) {
    const inAllowlist = options.allowedDomains.some(
      d => hostname === d.toLowerCase() || hostname.endsWith('.' + d.toLowerCase())
    );
    if (!inAllowlist) {
      throw new SSRFError(
        `Domain not in allowlist: ${hostname}`,
        url,
        'domain_not_allowed'
      );
    }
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

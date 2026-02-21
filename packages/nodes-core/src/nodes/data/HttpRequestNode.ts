import { BaseNode, NodeContext, NodeResult } from '@f8synapse/engine';
import { TenantContext } from '@f8synapse/engine';
import { logger } from '@f8synapse/engine';
import { validateURL, SSRFError } from '@f8synapse/engine';

export interface HttpRequestConfig {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  headers?: Record<string, string>;
  params?: Record<string, any>;
  body?: any;
  timeout?: number;
  isAlert?: boolean; // Flag to indicate this request is an alert/notification
  /** Optional domain allowlist for SSRF protection. If provided, only these domains are allowed. */
  allowedDomains?: string[];
}

export class HttpRequestNode implements BaseNode {
  type = 'http_request';

  async execute(
    config: Record<string, any>,
    _context: NodeContext,
    tenantContext?: TenantContext
  ): Promise<NodeResult> {
    const {
      url,
      method = 'GET',
      headers = {},
      params,
      body,
      timeout = 10000,
      isAlert = false,
      allowedDomains,
    } = config as HttpRequestConfig;

    // Alert Capping Logic
    if (isAlert && tenantContext) {
      if (!tenantContext.metadata) tenantContext.metadata = {};
      if (!tenantContext.metadata.properties) tenantContext.metadata.properties = {};

      const alertCount = (tenantContext.metadata.properties.alertCount || 0) + 1;
      const MAX_ALERTS_PER_EXECUTION = 5;

      if (alertCount > MAX_ALERTS_PER_EXECUTION) {
        logger.warn(`Alert cap reached (${MAX_ALERTS_PER_EXECUTION}). Skipping alert.`);
        return {
          success: false,
          error: `Alert cap reached: Maximum ${MAX_ALERTS_PER_EXECUTION} alerts allowed per execution.`,
        };
      }

      tenantContext.metadata.properties.alertCount = alertCount;
      logger.info(`Alert count: ${alertCount}/${MAX_ALERTS_PER_EXECUTION}`);
    }

    try {
      // SSRF Protection — validate URL before making any network request
      try {
        validateURL(url, { allowedDomains });
      } catch (ssrfError) {
        if (ssrfError instanceof SSRFError) {
          // Log at warn level — use only the hostname, not the full URL to avoid
          // leaking query params that may contain secrets
          let hostname = '';
          try {
            hostname = new URL(url).hostname;
          } catch {
            // If URL is unparseable, log what we can
            hostname = url.substring(0, 50);
          }
          logger.warn('SSRF protection blocked request', {
            hostname,
            code: ssrfError.code,
            tenantId: tenantContext?.tenantId,
          });
          return {
            success: false,
            error: ssrfError.message,
          };
        }
        throw ssrfError;
      }

      if (!tenantContext?.http) {
        throw new Error('HTTP adapter not available in tenant context.');
      }

      // Build URL with params if provided
      let requestUrl = url;
      if (params && method === 'GET') {
        const searchParams = new URLSearchParams(params);
        requestUrl += (url.includes('?') ? '&' : '?') + searchParams.toString();
      }

      // Re-validate the final request URL after appending query params —
      // params should not change the host, but validate defensively
      if (requestUrl !== url) {
        try {
          validateURL(requestUrl, { allowedDomains });
        } catch (ssrfError) {
          if (ssrfError instanceof SSRFError) {
            logger.warn('SSRF protection blocked request after param append', {
              code: ssrfError.code,
              tenantId: tenantContext?.tenantId,
            });
            return {
              success: false,
              error: ssrfError.message,
            };
          }
          throw ssrfError;
        }
      }

      // Setup request options
      const requestOptions: RequestInit = {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
      };

      // Add body for non-GET requests
      if (body && method !== 'GET') {
        requestOptions.body = typeof body === 'string' ? body : JSON.stringify(body);
      }

      logger.info(`Making ${method} request`, {
        hostname: new URL(requestUrl).hostname,
        method,
        tenantId: tenantContext?.tenantId,
      });

      // Make the request with timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      const response = await tenantContext.http.fetch(requestUrl, {
        ...requestOptions,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Parse response
      const contentType = response.headers.get('content-type') || '';
      let responseData;

      if (contentType.includes('application/json')) {
        responseData = await response.json();
      } else {
        responseData = await response.text();
      }

      // Convert headers to object (handling potential compatibility issues)
      const headersObj: Record<string, string> = {};
      if (response.headers.entries) {
        for (const [key, value] of response.headers.entries()) {
          headersObj[key] = value;
        }
      } else if (response.headers.forEach) {
        response.headers.forEach((value: string, key: string) => {
          headersObj[key] = value;
        });
      }

      const result = {
        status: response.status,
        statusText: response.statusText,
        headers: headersObj,
        data: responseData,
      };

      if (!response.ok) {
        logger.warn(`HTTP request failed: ${response.status} ${response.statusText}`);
        return {
          success: false,
          error: `HTTP ${response.status}: ${response.statusText}`,
          data: result,
        };
      }

      logger.info(`HTTP request successful: ${response.status}`);

      return {
        success: true,
        data: result,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`HTTP request failed: ${errorMessage}`);

      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  validate(config: HttpRequestConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!config.url) {
      errors.push('URL is required');
    }

    if (config.url && !this.isValidUrl(config.url)) {
      errors.push('URL must be a valid HTTP/HTTPS URL');
    }

    // Validate URL for SSRF safety at validation time too
    if (config.url && this.isValidUrl(config.url)) {
      try {
        validateURL(config.url, { allowedDomains: config.allowedDomains });
      } catch (ssrfError) {
        if (ssrfError instanceof SSRFError) {
          errors.push(ssrfError.message);
        }
      }
    }

    if (config.method && !['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(config.method)) {
      errors.push('Method must be one of: GET, POST, PUT, DELETE, PATCH');
    }

    if (config.timeout && (config.timeout < 1000 || config.timeout > 60000)) {
      errors.push('Timeout must be between 1000 and 60000 milliseconds');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  private isValidUrl(url: string): boolean {
    try {
      const parsedUrl = new URL(url);
      return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:';
    } catch {
      return false;
    }
  }
}

const _default: HttpRequestNode = new HttpRequestNode();
export default _default;

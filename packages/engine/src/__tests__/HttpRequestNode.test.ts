/**
 * HttpRequestNode SSRF protection tests.
 *
 * Tests SSRF (Server-Side Request Forgery) protection for the HttpRequestNode.
 * Private IPs, loopback addresses, and cloud metadata endpoints are blocked.
 *
 * Uses validateURL() directly (exported from @f8synapse/engine) since it is the
 * same function used by HttpRequestNode for SSRF validation. Also tests through
 * node execution using an inline HttpRequestNode-compatible implementation.
 *
 * RFC 1918: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
 * RFC 6598: 100.64.0.0/10 (CGN range)
 * Loopback: 127.0.0.0/8
 * AWS Metadata: 169.254.169.254
 *
 * Coverage target: 02-02 — HttpRequestNode SSRF protection tests
 */
import { describe, it, expect } from 'vitest';
import { validateURL, SSRFError } from '../index';
import { createWorkflowEngine } from '../engine/factory';
import { MemoryExecutionStore } from '../persistence/MemoryExecutionStore';
import { INodeImplementation } from '../engine/NodeRegistry';
import { TenantContext } from '../engine/types';
import { WorkflowDefinition } from '../types/node';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTenantContext(id = 'ssrf-test'): TenantContext {
  return { tenantId: id };
}

/**
 * Makes an inline HttpRequestNode-compatible implementation that performs
 * SSRF validation before attempting any network request.
 */
function makeHttpRequestNode(): INodeImplementation {
  return {
    type: 'http_request',
    execute: async (config: Record<string, unknown>) => {
      const url = config['url'] as string;

      if (!url) {
        return { success: false, error: 'URL is required' };
      }

      try {
        validateURL(url);
      } catch (err) {
        if (err instanceof SSRFError) {
          return {
            success: false,
            error: err.message,
          };
        }
        throw err;
      }

      // SSRF check passed — in real usage we'd make the HTTP request here.
      // For these tests we return a mock success response.
      return {
        success: true,
        data: { status: 200, url },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// validateURL direct tests (unit tests for the SSRF protection function)
// ---------------------------------------------------------------------------

describe('validateURL() — SSRF protection (direct)', () => {
  it('1 - blocks AWS metadata endpoint (169.254.169.254)', () => {
    expect(() => validateURL('http://169.254.169.254/latest/meta-data')).toThrow(SSRFError);
    expect(() => validateURL('http://169.254.169.254/latest/meta-data')).toThrow(/metadata endpoint/i);
  });

  it('2 - blocks RFC 1918 private IP 10.0.0.1', () => {
    expect(() => validateURL('http://10.0.0.1/internal')).toThrow(SSRFError);
    expect(() => validateURL('http://10.0.0.1/internal')).toThrow(/private IP/i);
  });

  it('3 - blocks RFC 1918 private IP 192.168.1.1', () => {
    expect(() => validateURL('http://192.168.1.1/admin')).toThrow(SSRFError);
    expect(() => validateURL('http://192.168.1.1/admin')).toThrow(/private IP/i);
  });

  it('4 - blocks RFC 1918 private IP range 172.16.0.1', () => {
    expect(() => validateURL('http://172.16.0.1/internal')).toThrow(SSRFError);
    expect(() => validateURL('http://172.16.0.1/internal')).toThrow(/private IP/i);
  });

  it('5 - blocks loopback address 127.0.0.1', () => {
    expect(() => validateURL('http://127.0.0.1:8080')).toThrow(SSRFError);
    expect(() => validateURL('http://127.0.0.1:8080')).toThrow(/localhost/i);
  });

  it('6 - blocks RFC 6598 CGN range 100.64.0.1', () => {
    expect(() => validateURL('http://100.64.0.1/api')).toThrow(SSRFError);
    expect(() => validateURL('http://100.64.0.1/api')).toThrow(/private IP/i);
  });

  it('7 - allows valid external URL (https://api.example.com)', () => {
    expect(() => validateURL('https://api.example.com/data')).not.toThrow();
  });

  it('8 - allows valid HTTP URL (http://example.com)', () => {
    expect(() => validateURL('http://example.com/endpoint')).not.toThrow();
  });

  it('9 - throws SSRFError for localhost by name', () => {
    expect(() => validateURL('http://localhost:3000/api')).toThrow(SSRFError);
    expect(() => validateURL('http://localhost:3000/api')).toThrow(/localhost/i);
  });
});

// ---------------------------------------------------------------------------
// HttpRequestNode through engine execution tests
// ---------------------------------------------------------------------------

describe('HttpRequestNode — SSRF protection (via engine execution)', () => {
  it('10 - request to 169.254.169.254 (AWS metadata) is blocked', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('ssrf-aws-meta');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeHttpRequestNode());

    const workflow: WorkflowDefinition = {
      name: 'ssrf-test-aws-meta',
      version: '2.0',
      startNode: 'request',
      nodes: {
        request: {
          id: 'request',
          type: 'http_request',
          config: { url: 'http://169.254.169.254/latest/meta-data' },
        },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    // The node should return success: false with SSRF blocked error
    expect(execution.results['request']).toBeDefined();
    expect(execution.results['request'].success).toBe(false);
    expect(execution.results['request'].error).toMatch(/Blocked/);

    await engine.close();
  });

  it('11 - request to 10.0.0.1 (RFC 1918) is blocked', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('ssrf-rfc1918');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeHttpRequestNode());

    const workflow: WorkflowDefinition = {
      name: 'ssrf-test-rfc1918',
      version: '2.0',
      startNode: 'request',
      nodes: {
        request: {
          id: 'request',
          type: 'http_request',
          config: { url: 'http://10.0.0.1/internal' },
        },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.results['request'].success).toBe(false);
    expect(execution.results['request'].error).toMatch(/Blocked/);

    await engine.close();
  });

  it('12 - request to 100.64.0.1 (RFC 6598 CGN) is blocked', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('ssrf-cgn');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeHttpRequestNode());

    const workflow: WorkflowDefinition = {
      name: 'ssrf-test-cgn',
      version: '2.0',
      startNode: 'request',
      nodes: {
        request: {
          id: 'request',
          type: 'http_request',
          config: { url: 'http://100.64.0.1/api' },
        },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.results['request'].success).toBe(false);
    expect(execution.results['request'].error).toMatch(/Blocked/);

    await engine.close();
  });

  it('13 - request to 127.0.0.1 (localhost) is blocked', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('ssrf-localhost');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeHttpRequestNode());

    const workflow: WorkflowDefinition = {
      name: 'ssrf-test-localhost',
      version: '2.0',
      startNode: 'request',
      nodes: {
        request: {
          id: 'request',
          type: 'http_request',
          config: { url: 'http://127.0.0.1:8080/api' },
        },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    expect(execution.results['request'].success).toBe(false);
    expect(execution.results['request'].error).toMatch(/Blocked/);

    await engine.close();
  });

  it('14 - request to valid external URL passes SSRF validation', async () => {
    const store = new MemoryExecutionStore({ provider: 'memory' });
    const tenantCtx = makeTenantContext('ssrf-external');
    const engine = createWorkflowEngine(tenantCtx, { store });
    engine.registry.register(makeHttpRequestNode());

    const workflow: WorkflowDefinition = {
      name: 'ssrf-test-external',
      version: '2.0',
      startNode: 'request',
      nodes: {
        request: {
          id: 'request',
          type: 'http_request',
          config: { url: 'https://api.example.com/data' },
        },
      },
    };

    const execution = await engine.executeWorkflow(workflow);

    // SSRF check passes — node returns success (mock response since no real HTTP adapter)
    expect(execution.results['request']).toBeDefined();
    expect(execution.results['request'].success).toBe(true);
    expect(execution.results['request'].data?.url).toBe('https://api.example.com/data');

    await engine.close();
  });
});

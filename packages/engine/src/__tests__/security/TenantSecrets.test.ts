/**
 * Tenant secret isolation regression tests.
 *
 * Verifies that:
 * 1. EnvSecretsAdapter reads only the tenant-prefixed env var (e.g. TENANT_A_MY_SECRET)
 * 2. Tenant B cannot read Tenant A's secrets via EnvSecretsAdapter
 * 3. InMemorySecretsAdapter scoped to tenant-a cannot read tenant-b secrets
 * 4. getSecret() returns null (not undefined, not throws) for non-existent keys
 *
 * Coverage target: SEC-05 / 01-03 — ISecretsAdapter aligned to
 * constructor-injected pattern with no per-call tenantId spoofing.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EnvSecretsAdapter } from '../../engine/adapters/secrets/env';
import { InMemorySecretsAdapter } from '../../engine/adapters/secrets/memory';
import { TenantContext } from '../../engine/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTenantContext(tenantId: string): TenantContext {
  return { tenantId };
}

// ---------------------------------------------------------------------------
// Env cleanup — prevent test pollution from process.env mutations
// ---------------------------------------------------------------------------

const envKeysSet: string[] = [];

function setEnv(key: string, value: string): void {
  envKeysSet.push(key);
  process.env[key] = value;
}

afterEach(() => {
  // Remove all keys set during the test
  for (const key of envKeysSet) {
    delete process.env[key];
  }
  envKeysSet.length = 0;
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('EnvSecretsAdapter — tenant isolation (SEC-05)', () => {
  it('1 - tenant-a reads TENANT_A_MY_SECRET from process.env', async () => {
    setEnv('TENANT_A_MY_SECRET', 'secret-value-for-a');

    const adapter = new EnvSecretsAdapter(makeTenantContext('tenant-a'));
    const value = await adapter.getSecret('MY_SECRET');

    expect(value).toBe('secret-value-for-a');
  });

  it('2 - tenant-b returns null for MY_SECRET when only TENANT_A_MY_SECRET is set', async () => {
    setEnv('TENANT_A_MY_SECRET', 'secret-value-for-a');

    // tenant-b constructs a prefixed key TENANT_B_MY_SECRET which is not set
    const adapterB = new EnvSecretsAdapter(makeTenantContext('tenant-b'));
    const value = await adapterB.getSecret('MY_SECRET');

    expect(value).toBeNull();
  });

  it('3 - getSecret() returns null (not undefined, not throws) for non-existent key', async () => {
    const adapter = new EnvSecretsAdapter(makeTenantContext('acme'));
    const value = await adapter.getSecret('DEFINITELY_DOES_NOT_EXIST');

    expect(value).toBeNull();
    expect(value).not.toBeUndefined();
  });

  it('4 - hyphenated tenant ID is sanitized for env var prefix', async () => {
    // tenant-id 'my-company' sanitizes to 'MY_COMPANY'
    setEnv('MY_COMPANY_API_KEY', 'company-key');

    const adapter = new EnvSecretsAdapter(makeTenantContext('my-company'));
    const value = await adapter.getSecret('API_KEY');

    expect(value).toBe('company-key');
  });
});

describe('InMemorySecretsAdapter — tenant isolation (01-03)', () => {
  it('5 - tenant-a adapter cannot read tenant-b secrets (separate instances)', async () => {
    const ctxA = makeTenantContext('tenant-a');
    const ctxB = makeTenantContext('tenant-b');

    const adapterA = new InMemorySecretsAdapter(ctxA, { SECRET: 'value-a' });
    const adapterB = new InMemorySecretsAdapter(ctxB, { SECRET: 'value-b' });

    // Each adapter is entirely separate — no shared state
    const valueFromA = await adapterA.getSecret('SECRET');
    const valueFromB = await adapterB.getSecret('SECRET');

    expect(valueFromA).toBe('value-a');
    expect(valueFromB).toBe('value-b');

    // tenant-a adapter has no knowledge of tenant-b secrets
    const crossTenantAttempt = await adapterA.getSecret('TENANT_B_SECRET');
    expect(crossTenantAttempt).toBeNull();
  });

  it('6 - InMemorySecretsAdapter.getSecret() returns null for missing key', async () => {
    const adapter = new InMemorySecretsAdapter(makeTenantContext('test-tenant'));
    const value = await adapter.getSecret('NONEXISTENT_KEY');

    expect(value).toBeNull();
    expect(value).not.toBeUndefined();
  });

  it('7 - setSecret then getSecret returns the stored value', async () => {
    const adapter = new InMemorySecretsAdapter(makeTenantContext('test-tenant'));
    await adapter.setSecret('API_KEY', 'stored-value');
    const value = await adapter.getSecret('API_KEY');

    expect(value).toBe('stored-value');
  });

  it('8 - clearing one adapter does not affect another', async () => {
    const adapterA = new InMemorySecretsAdapter(
      makeTenantContext('tenant-a'),
      { KEY: 'value-from-a' }
    );
    const adapterB = new InMemorySecretsAdapter(
      makeTenantContext('tenant-b'),
      { KEY: 'value-from-b' }
    );

    await adapterA.clearAll();

    // tenant-a secrets cleared
    expect(await adapterA.getSecret('KEY')).toBeNull();
    // tenant-b secrets unaffected
    expect(await adapterB.getSecret('KEY')).toBe('value-from-b');
  });
});

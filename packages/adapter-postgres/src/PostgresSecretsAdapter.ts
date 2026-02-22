import type { Pool } from 'pg';
import type { ISecretsAdapter } from '@f8synapse/engine';

/**
 * PostgreSQL-backed Secrets Adapter for @f8synapse/engine
 *
 * Implements ISecretsAdapter using the `pg` (node-postgres) driver, storing
 * secrets in the f8synapse_secrets table. All queries are parameterized.
 *
 * The tenantId is injected at construction time — no cross-tenant access possible.
 *
 * @example
 * ```typescript
 * import { Pool } from 'pg';
 * import { PostgresSecretsAdapter } from '@f8synapse/adapter-postgres';
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * const secrets = new PostgresSecretsAdapter('tenant-123', pool);
 * await secrets.setSecret('API_KEY', 'sk-...');
 * const key = await secrets.getSecret('API_KEY'); // 'sk-...'
 * ```
 */
export class PostgresSecretsAdapter implements ISecretsAdapter {
  private readonly tenantId: string;
  private readonly pool: Pool;

  constructor(tenantId: string, pool: Pool) {
    this.tenantId = tenantId;
    this.pool = pool;
  }

  /**
   * Retrieves a secret by key for this tenant.
   * Returns null if the key does not exist.
   */
  async getSecret(key: string): Promise<string | null> {
    const result = await this.pool.query(
      `SELECT value FROM f8synapse_secrets WHERE tenant_id = $1 AND key = $2`,
      [this.tenantId, key],
    );
    if (result.rows.length === 0) {
      return null;
    }
    return result.rows[0].value as string;
  }

  /**
   * Sets a secret value for this tenant.
   * Uses INSERT ... ON CONFLICT DO UPDATE for upsert semantics.
   */
  async setSecret(key: string, value: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO f8synapse_secrets (tenant_id, key, value)
       VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = $3`,
      [this.tenantId, key, value],
    );
  }
}

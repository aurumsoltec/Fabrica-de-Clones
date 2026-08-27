import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P2.03 verification gate — "Integration tests green; rows visible to class 7
 * harness."
 *
 * Runs against real PostgreSQL as the non-owner `vyra_app` role, because RLS,
 * FORCE RLS and GUC semantics cannot be established by a mock.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let admin: Client;

/** Run `fn` as vyra_app inside a transaction with the tenant GUC set. */
async function asTenant<T>(
  client: Client,
  tenantId: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE vyra_app');
    if (tenantId !== null) {
      // set_config(..., is_local => true) is the parameterisable equivalent of
      // SET LOCAL. `SET LOCAL x = '<value>'` cannot take a bind parameter, so
      // it forces string interpolation — which is precisely what FF-22 rejects.
      await client.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', tenantId]);
    }
    const result = await fn();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  admin = new Client({ connectionString: adminUrl.replace(/\/[^/]+$/, `/${dbName}`) });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  // Seed two tenants and one membership each, as the owner.
  await admin.query(
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'Tenant A','tenant-a'), ($2,'Tenant B','tenant-b')`,
    [TENANT_A, TENANT_B],
  );
  await admin.query(
    `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user'), ($4,$5,$6,'portal_user')`,
    [randomUUID(), TENANT_A, randomUUID(), randomUUID(), TENANT_B, randomUUID()],
  );
}, 180_000);

afterAll(async () => {
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

describe('AC-1 — tenant has the columns fixed by database-schema.md §3.1', () => {
  it('exposes id, name, slug, status, created_at, updated_at', async () => {
    const rows = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'tenant' ORDER BY column_name`,
    );
    expect(rows.rows.map((r) => r.column_name)).toEqual([
      'created_at', 'id', 'name', 'slug', 'status', 'updated_at',
    ]);
  });

  it('slug is unique', async () => {
    await expect(
      admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'dup','tenant-a')`, [randomUUID()]),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('status is a native enum with the lifecycle values (§1)', async () => {
    const rows = await admin.query<{ enumlabel: string }>(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typname = 'tenant_status' ORDER BY e.enumsortorder`,
    );
    expect(rows.rows.map((r) => r.enumlabel)).toEqual(['active', 'suspended', 'closed']);
  });

  it('is platform-owned: no tenant_id and no RLS (§2)', async () => {
    const cols = await admin.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name='tenant' AND column_name='tenant_id'`,
    );
    expect(cols.rowCount).toBe(0);
    const rls = await admin.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE relname='tenant'`,
    );
    expect(rls.rows[0]!.relrowsecurity).toBe(false);
  });
});

describe('AC-2 — membership is tenant-scoped and RLS-isolated', () => {
  it('has RLS enabled AND forced (migrations.md §2)', async () => {
    const rows = await admin.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname='membership'`,
    );
    expect(rows.rows[0]!.relrowsecurity).toBe(true);
    expect(rows.rows[0]!.relforcerowsecurity).toBe(true);
  });

  it('has an isolation policy covering read and write', async () => {
    const rows = await admin.query<{ policyname: string; cmd: string; qual: string; with_check: string }>(
      `SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE tablename='membership'`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]!.policyname).toBe('membership_tenant_isolation');
    expect(rows.rows[0]!.cmd).toBe('ALL');
    expect(rows.rows[0]!.qual).toContain('vyra.tenant_id');
    expect(rows.rows[0]!.with_check).toContain('vyra.tenant_id');
  });

  it('tenant A sees only its own membership', async () => {
    const count = await asTenant(admin, TENANT_A, async () => {
      const r = await admin.query<{ c: string }>('SELECT count(*)::text AS c FROM membership');
      return Number(r.rows[0]!.c);
    });
    expect(count).toBe(1);
  });

  it('EX-P2-01: with no GUC set, zero rows are returned rather than tenant B rows', async () => {
    const count = await asTenant(admin, null, async () => {
      const r = await admin.query<{ c: string }>('SELECT count(*)::text AS c FROM membership');
      return Number(r.rows[0]!.c);
    });
    expect(count, 'an unset GUC must yield zero rows, not every row').toBe(0);
  });

  it('tenant A cannot insert a row belonging to tenant B (WITH CHECK)', async () => {
    await expect(
      asTenant(admin, TENANT_A, async () => {
        await admin.query(
          `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
          [randomUUID(), TENANT_B, randomUUID()],
        );
      }),
    ).rejects.toThrow(/row-level security|violates/i);
  });

  it('tenant A cannot update or delete tenant B rows', async () => {
    const updated = await asTenant(admin, TENANT_A, async () => {
      const r = await admin.query(`UPDATE membership SET role='portal_user' WHERE tenant_id = $1`, [TENANT_B]);
      return r.rowCount;
    });
    expect(updated).toBe(0);

    const deleted = await asTenant(admin, TENANT_A, async () => {
      const r = await admin.query(`DELETE FROM membership WHERE tenant_id = $1`, [TENANT_B]);
      return r.rowCount;
    });
    expect(deleted).toBe(0);
  });

  it('has the (tenant_id, ...) composite index (migrations.md §2.4)', async () => {
    const rows = await admin.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE tablename='membership' AND indexname='membership_tenant_user_idx'`,
    );
    expect(rows.rows[0]!.indexdef).toContain('tenant_id');
  });
});

describe('AC-3 — one portal user per tenant is policy, not schema', () => {
  it('the schema permits a second membership, so the limit can be lifted without a destructive migration', async () => {
    const inserted = await asTenant(admin, TENANT_A, async () => {
      const r = await admin.query(
        `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
        [randomUUID(), TENANT_A, randomUUID()],
      );
      return r.rowCount;
    });
    expect(inserted).toBe(1);
  });

  it('but a duplicate (tenant_id, user_id) is still rejected', async () => {
    const userId = randomUUID();
    await asTenant(admin, TENANT_A, async () => {
      await admin.query(
        `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
        [randomUUID(), TENANT_A, userId],
      );
    });
    await expect(
      asTenant(admin, TENANT_A, async () => {
        await admin.query(
          `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
          [randomUUID(), TENANT_A, userId],
        );
      }),
    ).rejects.toThrow(/duplicate key|unique/i);
  });
});

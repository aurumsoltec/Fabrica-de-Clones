import { Client } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * Migration 0005 — the session table's platform branch resolves *any*
 * session by token hash, not only NULL-tenant ones (P3.02).
 *
 * `session` is the authentication primitive: the code path resolving a
 * bearer token runs before the caller's tenant is known, so it cannot be
 * gated behind a tenant GUC the way ordinary tenant-scoped reads are.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '41111111-1111-1111-1111-111111111111';
const TENANT_B = '42222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let admin: Client;
let userA: string;
let userInternal: string;
let sessionTenantA: string;
let sessionPlatform: string;

async function asRole<T>(
  client: Client,
  opts: { tenantId?: string | null; scope?: 'platform' | 'tenant' },
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE vyra_app');
    if (opts.tenantId) {
      await client.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', opts.tenantId]);
    }
    if (opts.scope === 'platform') {
      await client.query('SELECT set_config($1, $2, true)', ['vyra.scope', 'platform']);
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

  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'SP A','sp-a'), ($2,'SP B','sp-b')`, [
    TENANT_A,
    TENANT_B,
  ]);
  userA = randomUUID();
  userInternal = randomUUID();
  await admin.query(
    `INSERT INTO "user" (id, email, password_hash, type) VALUES ($1,'sp-a@x.test','h','portal')`,
    [userA],
  );
  await admin.query(
    `INSERT INTO "user" (id, email, password_hash, type, internal_role)
     VALUES ($1,'sp-int@x.test','h','internal','ADMIN')`,
    [userInternal],
  );

  sessionTenantA = createHash('sha256').update(randomUUID()).digest('hex');
  await admin.query(
    `INSERT INTO session (id, user_id, tenant_id, expires_at) VALUES ($1,$2,$3, now() + interval '1 hour')`,
    [sessionTenantA, userA, TENANT_A],
  );

  sessionPlatform = createHash('sha256').update(randomUUID()).digest('hex');
  await admin.query(
    `INSERT INTO session (id, user_id, tenant_id, expires_at) VALUES ($1,$2,NULL, now() + interval '1 hour')`,
    [sessionPlatform, userInternal],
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

describe('session token lookup under platform scope (migration 0005)', () => {
  it('resolves a portal-user session (real tenant_id) by hash under platform scope', async () => {
    const row = await asRole(admin, { scope: 'platform' }, async () => {
      const r = await admin.query('SELECT id, tenant_id FROM session WHERE id = $1', [sessionTenantA]);
      return r.rows[0];
    });
    expect(row).toBeDefined();
    expect(row.tenant_id).toBe(TENANT_A);
  });

  it('resolves a NULL-tenant (internal-staff) session by hash under platform scope', async () => {
    const row = await asRole(admin, { scope: 'platform' }, async () => {
      const r = await admin.query('SELECT id FROM session WHERE id = $1', [sessionPlatform]);
      return r.rows[0];
    });
    expect(row).toBeDefined();
  });

  it('touches last_seen_at on a real-tenant session from platform scope (EX-P3-01 revocation path)', async () => {
    const updated = await asRole(admin, { scope: 'platform' }, async () => {
      const r = await admin.query('UPDATE session SET last_seen_at = now() WHERE id = $1', [
        sessionTenantA,
      ]);
      return r.rowCount;
    });
    expect(updated).toBe(1);
  });

  it('EX-P3-01 — revokes a real-tenant session from platform scope', async () => {
    const revoked = await asRole(admin, { scope: 'platform' }, async () => {
      const r = await admin.query('UPDATE session SET revoked_at = now() WHERE id = $1', [
        sessionTenantA,
      ]);
      return r.rowCount;
    });
    expect(revoked).toBe(1);

    const row = await admin.query('SELECT revoked_at FROM session WHERE id = $1', [sessionTenantA]);
    expect(row.rows[0]!.revoked_at).not.toBeNull();
  });
});

describe('tenant scope is unaffected — still cannot reach another tenant (no regression)', () => {
  it('tenant A scope still cannot see a tenant B session', async () => {
    const otherSession = createHash('sha256').update(randomUUID()).digest('hex');
    await admin.query(
      `INSERT INTO session (id, user_id, tenant_id, expires_at) VALUES ($1,$2,$3, now() + interval '1 hour')`,
      [otherSession, userA, TENANT_B],
    );

    const count = await asRole(admin, { tenantId: TENANT_A }, async () => {
      const r = await admin.query('SELECT count(*)::int AS c FROM session WHERE id = $1', [
        otherSession,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(count).toBe(0);
  });

  it('with no GUC set at all, zero rows are returned (fails closed)', async () => {
    const count = await asRole(admin, {}, async () => {
      const r = await admin.query('SELECT count(*)::int AS c FROM session WHERE id = $1', [
        sessionTenantA,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(count).toBe(0);
  });

  it('tenant A cannot write to a tenant B session even by primary key', async () => {
    const otherSession = createHash('sha256').update(randomUUID()).digest('hex');
    await admin.query(
      `INSERT INTO session (id, user_id, tenant_id, expires_at) VALUES ($1,$2,$3, now() + interval '1 hour')`,
      [otherSession, userA, TENANT_B],
    );
    const updated = await asRole(admin, { tenantId: TENANT_A }, async () => {
      const r = await admin.query('UPDATE session SET revoked_at = now() WHERE id = $1', [
        otherSession,
      ]);
      return r.rowCount;
    });
    expect(updated).toBe(0);
  });
});

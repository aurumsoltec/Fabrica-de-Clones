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
 * Migration 0004 — the canonical role model and MFA/session columns
 * (P3.02, P3.03, P3.06) against real PostgreSQL.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '31111111-1111-1111-1111-111111111111';
const TENANT_B = '32222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let admin: Client;

async function asTenant<T>(client: Client, tenantId: string | null, fn: () => Promise<T>): Promise<T> {
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL ROLE vyra_app');
    if (tenantId !== null) {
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

  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'RM A','rm-a'), ($2,'RM B','rm-b')`, [
    TENANT_A,
    TENANT_B,
  ]);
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

describe('internal_role (P3.06 AC-1)', () => {
  it('enumerates exactly the six internal roles', async () => {
    const rows = await admin.query<{ enumlabel: string }>(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typname = 'internal_role' ORDER BY e.enumsortorder`,
    );
    expect(rows.rows.map((r) => r.enumlabel)).toEqual([
      'SUPER_ADMIN',
      'ADMIN',
      'OPERATIONS_MANAGER',
      'CONTENT_STRATEGIST',
      'QA_REVIEWER',
      'PUBLISHER',
    ]);
  });

  it('rejects an internal user with no internal_role', async () => {
    await expect(
      admin.query(
        `INSERT INTO "user" (id, email, password_hash, type) VALUES ($1,'no-role@rm.test','h','internal')`,
        [randomUUID()],
      ),
    ).rejects.toThrow(/user_internal_role_matches_type|check constraint/i);
  });

  it('rejects a portal user carrying an internal_role', async () => {
    await expect(
      admin.query(
        `INSERT INTO "user" (id, email, password_hash, type, internal_role)
         VALUES ($1,'portal-with-role@rm.test','h','portal','ADMIN')`,
        [randomUUID()],
      ),
    ).rejects.toThrow(/user_internal_role_matches_type|check constraint/i);
  });

  it('accepts an internal user with a matching internal_role', async () => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash, type, internal_role)
       VALUES ($1,'super@rm.test','h','internal','SUPER_ADMIN')`,
      [id],
    );
    const row = await admin.query(`SELECT internal_role FROM "user" WHERE id = $1`, [id]);
    expect(row.rows[0]!.internal_role).toBe('SUPER_ADMIN');
  });

  it('rejects a role outside the enumerated six', async () => {
    await expect(
      admin.query(
        `INSERT INTO "user" (id, email, password_hash, type, internal_role)
         VALUES ($1,'bogus@rm.test','h','internal','OWNER')`,
        [randomUUID()],
      ),
    ).rejects.toThrow(/invalid input value for enum/i);
  });
});

describe('portal_role — membership (P3.06)', () => {
  it('carries exactly one value: portal_user', async () => {
    const rows = await admin.query<{ enumlabel: string }>(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
       WHERE t.typname = 'portal_role' ORDER BY e.enumsortorder`,
    );
    expect(rows.rows.map((r) => r.enumlabel)).toEqual(['portal_user']);
  });

  it('the old membership_role placeholder type no longer exists', async () => {
    const rows = await admin.query(`SELECT 1 FROM pg_type WHERE typname = 'membership_role'`);
    expect(rows.rowCount).toBe(0);
  });
});

describe('identity_owner_grant — a distinct grant from portal_user (P3.06 AC-5)', () => {
  it('has RLS enabled and forced, with a tenant isolation policy', async () => {
    const rows = await admin.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'identity_owner_grant'`,
    );
    expect(rows.rows[0]!.relrowsecurity).toBe(true);
    expect(rows.rows[0]!.relforcerowsecurity).toBe(true);

    const policies = await admin.query(
      `SELECT policyname FROM pg_policies WHERE tablename = 'identity_owner_grant'`,
    );
    expect(policies.rows.map((r) => r.policyname)).toContain('identity_owner_grant_tenant_isolation');
  });

  it('the same user can hold a portal_user membership and an identity_owner grant independently', async () => {
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash, type) VALUES ($1,'both@rm.test','h','portal')`,
      [userId],
    );
    await admin.query(
      `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
      [randomUUID(), TENANT_A, userId],
    );
    await admin.query(
      `INSERT INTO identity_owner_grant (id, tenant_id, user_id) VALUES ($1,$2,$3)`,
      [randomUUID(), TENANT_A, userId],
    );

    const membership = await admin.query(
      `SELECT role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
      [TENANT_A, userId],
    );
    const grant = await admin.query(
      `SELECT revoked_at FROM identity_owner_grant WHERE tenant_id = $1 AND user_id = $2`,
      [TENANT_A, userId],
    );
    expect(membership.rows[0]!.role).toBe('portal_user');
    expect(grant.rows[0]!.revoked_at).toBeNull();

    // Revoking the identity_owner grant leaves the portal_user membership untouched.
    await admin.query(`UPDATE identity_owner_grant SET revoked_at = now() WHERE tenant_id = $1 AND user_id = $2`, [
      TENANT_A,
      userId,
    ]);
    const membershipAfter = await admin.query(
      `SELECT role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
      [TENANT_A, userId],
    );
    expect(membershipAfter.rows[0]!.role).toBe('portal_user');
  });

  it('tenant A cannot read or write tenant B identity_owner_grant rows', async () => {
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash, type) VALUES ($1,'iso@rm.test','h','portal')`,
      [userId],
    );
    await admin.query(`INSERT INTO identity_owner_grant (id, tenant_id, user_id) VALUES ($1,$2,$3)`, [
      randomUUID(),
      TENANT_B,
      userId,
    ]);

    const seenFromA = await asTenant(admin, TENANT_A, async () => {
      const r = await admin.query(`SELECT count(*)::text AS c FROM identity_owner_grant WHERE user_id = $1`, [
        userId,
      ]);
      return Number(r.rows[0]!.c);
    });
    expect(seenFromA).toBe(0);

    await expect(
      asTenant(admin, TENANT_A, async () => {
        await admin.query(`INSERT INTO identity_owner_grant (id, tenant_id, user_id) VALUES ($1,$2,$3)`, [
          randomUUID(),
          TENANT_B,
          randomUUID(),
        ]);
      }),
    ).rejects.toThrow(/row-level security|violates/i);
  });
});

describe('session.mfa_verified (P3.02, P3.03)', () => {
  it('defaults to true', async () => {
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash, type) VALUES ($1,'sess@rm.test','h','portal')`,
      [userId],
    );
    const sessionId = randomUUID();
    await admin.query(
      `INSERT INTO session (id, user_id, expires_at) VALUES ($1,$2, now() + interval '1 hour')`,
      [sessionId, userId],
    );
    const row = await admin.query(`SELECT mfa_verified FROM session WHERE id = $1`, [sessionId]);
    expect(row.rows[0]!.mfa_verified).toBe(true);
  });

  it('can be set false to gate a pending-MFA session', async () => {
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash, type) VALUES ($1,'sess2@rm.test','h','portal')`,
      [userId],
    );
    const sessionId = randomUUID();
    await admin.query(
      `INSERT INTO session (id, user_id, expires_at, mfa_verified) VALUES ($1,$2, now() + interval '1 hour', false)`,
      [sessionId, userId],
    );
    const row = await admin.query(`SELECT mfa_verified FROM session WHERE id = $1`, [sessionId]);
    expect(row.rows[0]!.mfa_verified).toBe(false);
  });
});

describe('user.mfa_last_used_step (P3.03 AC-3 — replay tracking)', () => {
  it('is nullable and stores a large step counter', async () => {
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash, type, mfa_last_used_step)
       VALUES ($1,'totp@rm.test','h','portal',$2)`,
      [userId, 59_594_345],
    );
    const row = await admin.query(`SELECT mfa_last_used_step FROM "user" WHERE id = $1`, [userId]);
    expect(Number(row.rows[0]!.mfa_last_used_step)).toBe(59_594_345);
  });
});

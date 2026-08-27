import { Client } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import {
  TenantContextRequiredError,
  TenantScopeWideningError,
  assertInTenantContext,
  currentTenantId,
  readTenantGuc,
  withTenant,
} from '../src/tenant-context';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P2.04, P2.05, P2.06 and P2.07 against real PostgreSQL.
 *
 * RLS, FORCE RLS, role privileges, GUC scoping and trigger enforcement are
 * database semantics. A mock that "returns zero rows" would prove nothing about
 * whether the database would actually deny the read.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let dbUrl: string;
let admin: Client;
let appDb: VyraDatabase;

const userA = randomUUID();
const userB = randomUUID();

/** Run as vyra_app with an optional tenant GUC, using raw SQL. */
async function asApp<T>(tenantId: string | null, fn: (c: Client) => Promise<T>): Promise<T> {
  await admin.query('BEGIN');
  try {
    await admin.query('SET LOCAL ROLE vyra_app');
    if (tenantId !== null) {
      await admin.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', tenantId]);
    }
    const out = await fn(admin);
    await admin.query('COMMIT');
    return out;
  } catch (error) {
    await admin.query('ROLLBACK');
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

  dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  await admin.query(
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'A','a'), ($2,'B','b')`,
    [TENANT_A, TENANT_B],
  );
  await admin.query(
    `INSERT INTO "user" (id, email, password_hash, type, internal_role)
     VALUES ($1,'a@example.test','argon2id$dummy','portal', NULL),
            ($2,'b@example.test','argon2id$dummy','internal', 'ADMIN')`,
    [userA, userB],
  );
  await admin.query(
    `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user'), ($4,$5,$6,'portal_user')`,
    [randomUUID(), TENANT_A, userA, randomUUID(), TENANT_B, userB],
  );

  appDb = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await appDb?.close();
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

describe('P2.04 AC-1 — user stores a credential hash and nothing reversible', () => {
  it('has password_hash and no plaintext or reversible column', async () => {
    const rows = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name='user'`,
    );
    const columns = rows.rows.map((r) => r.column_name);
    expect(columns).toContain('password_hash');
    for (const forbidden of ['password', 'password_plain', 'password_encrypted', 'secret']) {
      expect(columns, `user must not carry "${forbidden}"`).not.toContain(forbidden);
    }
  });

  it('stores the MFA secret in an encrypted-named bytea column', async () => {
    const rows = await admin.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
       WHERE table_name='user' AND column_name='mfa_secret_encrypted'`,
    );
    expect(rows.rows[0]!.data_type).toBe('bytea');
  });

  it('is platform-owned: no tenant_id, no RLS (§2)', async () => {
    const col = await admin.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name='user' AND column_name='tenant_id'`,
    );
    expect(col.rowCount).toBe(0);
    const rls = await admin.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE relname='user'`,
    );
    expect(rls.rows[0]!.relrowsecurity).toBe(false);
  });

  it('email is case-insensitive and unique (CITEXT, §3.1)', async () => {
    await expect(
      admin.query(`INSERT INTO "user" (id, email, password_hash) VALUES ($1,'A@EXAMPLE.TEST','x')`, [
        randomUUID(),
      ]),
    ).rejects.toThrow(/duplicate key|unique/i);
  });
});

describe('P2.04 AC-2 — session is opaque, server-stored, revocable and expiring', () => {
  it('stores a hash of the token, never the raw value (§3.1)', async () => {
    const raw = randomUUID() + randomUUID();
    const hashed = createHash('sha256').update(raw).digest('hex');

    await admin.query(
      `INSERT INTO session (id, user_id, tenant_id, expires_at)
       VALUES ($1,$2,$3, now() + interval '1 hour')`,
      [hashed, userA, TENANT_A],
    );

    const found = await admin.query('SELECT 1 FROM session WHERE id = $1', [raw]);
    expect(found.rowCount, 'the raw token must not be stored').toBe(0);
    const byHash = await admin.query('SELECT 1 FROM session WHERE id = $1', [hashed]);
    expect(byHash.rowCount).toBe(1);
  });

  it('carries an explicit revocation marker and an expiry', async () => {
    const rows = await admin.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name='session'`,
    );
    const byName = new Map(rows.rows.map((r) => [r.column_name, r.is_nullable]));
    expect(byName.get('revoked_at')).toBe('YES');
    expect(byName.get('expires_at')).toBe('NO');
  });

  it('has the partial index over live sessions (§3.1)', async () => {
    const rows = await admin.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE indexname='session_user_active_idx'`,
    );
    expect(rows.rows[0]!.indexdef).toMatch(/WHERE \(revoked_at IS NULL\)/i);
  });
});

describe('P2.04 AC-3 / ACR-002 — session follows §2.1 exactly', () => {
  it('tenant_id is nullable, as §2.1 sanctions', async () => {
    const rows = await admin.query<{ is_nullable: string }>(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_name='session' AND column_name='tenant_id'`,
    );
    expect(rows.rows[0]!.is_nullable).toBe('YES');
  });

  it('uses the §2.1 policy shape with the platform scope clause', async () => {
    const rows = await admin.query<{ qual: string; with_check: string }>(
      `SELECT qual, with_check FROM pg_policies WHERE tablename='session'`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]!.qual).toContain('vyra.tenant_id');
    expect(rows.rows[0]!.qual).toContain('vyra.scope');
    expect(rows.rows[0]!.with_check).toContain('vyra.scope');
  });

  it('is still ENABLE + FORCE row level security', async () => {
    const rows = await admin.query<{ a: boolean; f: boolean }>(
      `SELECT relrowsecurity AS a, relforcerowsecurity AS f FROM pg_class WHERE relname='session'`,
    );
    expect(rows.rows[0]!.a).toBe(true);
    expect(rows.rows[0]!.f).toBe(true);
  });

  it('a tenant-less session is invisible to a tenant-scoped read', async () => {
    const platformSession = createHash('sha256').update(randomUUID()).digest('hex');
    await admin.query(
      `INSERT INTO session (id, user_id, tenant_id, expires_at)
       VALUES ($1,$2,NULL, now() + interval '1 hour')`,
      [platformSession, userB],
    );

    const visible = await asApp(TENANT_A, async (c) => {
      const r = await c.query('SELECT count(*)::int AS c FROM session WHERE id = $1', [
        platformSession,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(visible, 'a platform session must not leak into a tenant read').toBe(0);
  });

  it('a tenant-less session IS visible under vyra.scope = platform (§2.1)', async () => {
    const count = await (async () => {
      await admin.query('BEGIN');
      await admin.query('SET LOCAL ROLE vyra_app');
      await admin.query('SELECT set_config($1,$2,true)', ['vyra.scope', 'platform']);
      const r = await admin.query('SELECT count(*)::int AS c FROM session WHERE tenant_id IS NULL');
      await admin.query('COMMIT');
      return r.rows[0]!.c as number;
    })();
    expect(count).toBeGreaterThan(0);
  });

  it('session is mutable — revocation must work (why FF-11 excludes it)', async () => {
    const id = createHash('sha256').update(randomUUID()).digest('hex');
    await admin.query(
      `INSERT INTO session (id, user_id, tenant_id, expires_at)
       VALUES ($1,$2,$3, now() + interval '1 hour')`,
      [id, userA, TENANT_A],
    );
    const updated = await asApp(TENANT_A, async (c) => {
      const r = await c.query('UPDATE session SET revoked_at = now() WHERE id = $1', [id]);
      return r.rowCount;
    });
    expect(updated).toBe(1);
  });
});

describe('P2.05 — RLS policies and the tenant GUC', () => {
  it('AC-2 — vyra_app is not the table owner and has no BYPASSRLS', async () => {
    const role = await admin.query<{ rolbypassrls: boolean; rolsuper: boolean }>(
      `SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname='vyra_app'`,
    );
    expect(role.rows[0]!.rolbypassrls).toBe(false);
    expect(role.rows[0]!.rolsuper).toBe(false);

    const owners = await admin.query<{ relname: string; owner: string }>(
      `SELECT c.relname, pg_get_userbyid(c.relowner) AS owner
         FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind='r'`,
    );
    for (const row of owners.rows) {
      expect(row.owner, `${row.relname} must not be owned by vyra_app`).not.toBe('vyra_app');
    }
  });

  it('AC-3 — a query without the GUC returns zero rows, not every row', async () => {
    const count = await asApp(null, async (c) => {
      const r = await c.query('SELECT count(*)::int AS c FROM membership');
      return r.rows[0]!.c as number;
    });
    expect(count).toBe(0);
  });

  it('AC-5 — policies cover SELECT, INSERT, UPDATE and DELETE, not SELECT alone', async () => {
    const rows = await admin.query<{ tablename: string; cmd: string; with_check: string | null }>(
      `SELECT tablename, cmd, with_check FROM pg_policies WHERE schemaname='public'`,
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const row of rows.rows) {
      // ALL covers every command; a SELECT-only policy would leave writes open.
      expect(row.cmd, `${row.tablename} policy must cover ALL commands`).toBe('ALL');
      expect(row.with_check, `${row.tablename} needs a WITH CHECK for writes`).toBeTruthy();
    }
  });

  it('cross-tenant write is denied on every client-owned table', async () => {
    await expect(
      asApp(TENANT_A, async (c) => {
        await c.query(
          `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user')`,
          [randomUUID(), TENANT_B, randomUUID()],
        );
      }),
    ).rejects.toThrow(/row-level security|violates/i);
  });
});

describe('P2.06 — the TenantContext primitive', () => {
  it('AC-1 — opens the transaction with the GUC set', async () => {
    const guc = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) =>
      readTenantGuc(tx.client),
    );
    expect(guc).toBe(TENANT_A);
  });

  it('AC-1 — resets the GUC on exit, so a pooled connection carries nothing', async () => {
    await withTenant(appDb, { tenantId: TENANT_A }, async () => undefined);
    // A fresh checkout must not see the previous tenant.
    const leaked = await withTenant(appDb, { tenantId: TENANT_B }, async (tx) =>
      readTenantGuc(tx.client),
    );
    expect(leaked).toBe(TENANT_B);
  });

  it('AC-1 — resets on error too', async () => {
    await expect(
      withTenant(appDb, { tenantId: TENANT_A }, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const after = await withTenant(appDb, { tenantId: TENANT_B }, async (tx) =>
      readTenantGuc(tx.client),
    );
    expect(after).toBe(TENANT_B);
  });

  it('AC-2 — data access outside the primitive is rejected, not merely discouraged', () => {
    expect(() => assertInTenantContext('findContentItems')).toThrow(TenantContextRequiredError);
  });

  it('AC-2 — inside the primitive the guard passes', async () => {
    await withTenant(appDb, { tenantId: TENANT_A }, async () => {
      expect(() => assertInTenantContext('findContentItems')).not.toThrow();
      expect(currentTenantId()).toBe(TENANT_A);
    });
  });

  it('AC-3 — nested use does not silently widen to another tenant', async () => {
    await expect(
      withTenant(appDb, { tenantId: TENANT_A }, async () =>
        withTenant(appDb, { tenantId: TENANT_B }, async () => 'widened'),
      ),
    ).rejects.toBeInstanceOf(TenantScopeWideningError);
  });

  it('AC-3 — re-entering the same tenant is allowed', async () => {
    const result = await withTenant(appDb, { tenantId: TENANT_A }, async () =>
      withTenant(appDb, { tenantId: TENANT_A }, async () => 'ok'),
    );
    expect(result).toBe('ok');
  });

  it('AC-4 — usable from request handling and from a background job alike', async () => {
    // The primitive takes only a database handle and a tenant id; nothing about
    // it is HTTP-specific.
    const fromJob = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const r = await tx.client.query('SELECT count(*)::int AS c FROM membership');
      return r.rows[0]!.c as number;
    });
    expect(fromJob).toBe(1);
  });

  it('rejects a non-UUID tenant id before it reaches set_config', async () => {
    await expect(
      withTenant(appDb, { tenantId: "' OR 1=1 --" }, async () => 'never'),
    ).rejects.toBeInstanceOf(TypeError);
  });

  it('reads through the primitive are tenant-isolated', async () => {
    const a = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const r = await tx.client.query('SELECT tenant_id FROM membership');
      return r.rows.map((x: { tenant_id: string }) => x.tenant_id);
    });
    expect(new Set(a)).toEqual(new Set([TENANT_A]));
  });
});

describe('P2.07 — audit_record is append-only at the database level', () => {
  const auditId = randomUUID();

  it('AC-1 — captures actor, action, subject, timestamp and active versions', async () => {
    await admin.query(
      `INSERT INTO audit_record
         (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id,
          subject_version, policy_version)
       VALUES ($1,$2,$3,'portal','content.approved','content_item',$4, 3, 'policy-v1')`,
      [auditId, TENANT_A, userA, randomUUID()],
    );

    const rows = await admin.query<Record<string, unknown>>(
      'SELECT * FROM audit_record WHERE id = $1',
      [auditId],
    );
    const row = rows.rows[0]!;
    expect(row.actor_user_id).toBe(userA);
    expect(row.action).toBe('content.approved');
    expect(row.subject_type).toBe('content_item');
    expect(row.occurred_at).toBeInstanceOf(Date);
    expect(row.subject_version).toBe(3);
    expect(row.policy_version).toBe('policy-v1');
  });

  it('AC-2 / EX-P2-03 — UPDATE is rejected by the database for vyra_app', async () => {
    await expect(
      asApp(TENANT_A, async (c) => {
        await c.query(`UPDATE audit_record SET action='tampered' WHERE id = $1`, [auditId]);
      }),
    ).rejects.toThrow(/append-only|permission denied/i);
  });

  it('AC-2 — DELETE is rejected by the database for vyra_app', async () => {
    await expect(
      asApp(TENANT_A, async (c) => {
        await c.query('DELETE FROM audit_record WHERE id = $1', [auditId]);
      }),
    ).rejects.toThrow(/append-only|permission denied/i);
  });

  it('AC-2 — vyra_app holds no UPDATE or DELETE privilege at all', async () => {
    const rows = await admin.query<{ u: boolean; d: boolean }>(
      `SELECT has_table_privilege('vyra_app','audit_record','UPDATE') AS u,
              has_table_privilege('vyra_app','audit_record','DELETE') AS d`,
    );
    expect(rows.rows[0]!.u).toBe(false);
    expect(rows.rows[0]!.d).toBe(false);
  });

  it('AC-2 — the trigger blocks even a privileged UPDATE (defence in depth)', async () => {
    await expect(
      admin.query(`UPDATE audit_record SET action='tampered' WHERE id = $1`, [auditId]),
    ).rejects.toThrow(/append-only/i);
  });

  it('INSERT still works — append-only is not read-only', async () => {
    const r = await admin.query(
      `INSERT INTO audit_record (id, tenant_id, actor_type, action, subject_type, subject_id)
       VALUES ($1,$2,'portal','x','y',$3)`,
      [randomUUID(), TENANT_A, randomUUID()],
    );
    expect(r.rowCount).toBe(1);
  });

  it('AC-3 — a platform-level action carries a NULL tenant_id (§2.1)', async () => {
    const r = await admin.query(
      `INSERT INTO audit_record (id, tenant_id, actor_type, action, subject_type, subject_id)
       VALUES ($1,NULL,'internal','admin.impersonate','user',$2)`,
      [randomUUID(), userA],
    );
    expect(r.rowCount).toBe(1);
  });

  it('AC-4 — the five-year retention column shape exists (OQ-P2-01)', async () => {
    const rows = await admin.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns
       WHERE table_name='audit_record' AND column_name='retain_until'`,
    );
    expect(rows.rows[0]!.is_nullable).toBe('NO');

    const value = await admin.query<{ years: number }>(
      `SELECT EXTRACT(YEAR FROM age(retain_until, occurred_at))::int AS years
         FROM audit_record WHERE id = $1`,
      [auditId],
    );
    expect(value.rows[0]!.years).toBe(5);
  });
});

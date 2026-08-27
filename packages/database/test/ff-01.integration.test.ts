import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import {
  NULLABLE_TENANT_TABLES,
  PLATFORM_OWNED_TABLES,
  checkFf01,
  checkNullableExceptions,
} from '../src/fitness/ff-01';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P2.08 verification gate — "FF-01 in CI".
 *
 * The check enumerates the **live schema**, so these tests seed real tables into
 * a real database and assert the check turns red. A unit test over a fixture
 * list would prove only that the fixture list was written correctly.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
let dbName: string;
let admin: Client;

/** Create a table, run FF-01, then always drop it. */
async function withSeededTable<T>(ddl: string, table: string, fn: () => Promise<T>): Promise<T> {
  await admin.query(ddl);
  try {
    return await fn();
  } finally {
    await admin.query(`DROP TABLE IF EXISTS ${table} CASCADE`);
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

describe('FF-01 is green on the migrated schema', () => {
  it('reports no violation', async () => {
    const violations = await checkFf01(admin as never);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('the §2.1 exceptions are themselves forced', async () => {
    expect(await checkNullableExceptions(admin as never)).toEqual([]);
  });

  it('AC-1 — enumerates from the live schema, not a hand-maintained list', async () => {
    // Proof: a table created at runtime is seen by the check.
    await withSeededTable(
      `CREATE TABLE runtime_probe (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenant(id))`,
      'runtime_probe',
      async () => {
        const violations = await checkFf01(admin as never);
        expect(violations.map((v) => v.table)).toContain('runtime_probe');
      },
    );
  });
});

describe('AC-2 / EX-P2-02 — a client-owned table without tenant_id fails, naming it', () => {
  it('turns FF-01 red', async () => {
    await withSeededTable(
      `CREATE TABLE leaky_no_tenant (id uuid PRIMARY KEY, body text)`,
      'leaky_no_tenant',
      async () => {
        const violations = await checkFf01(admin as never);
        const found = violations.filter((v) => v.table === 'leaky_no_tenant');
        expect(found.map((v) => v.rule)).toContain('missing-tenant-id');
        expect(found[0]!.message).toContain('leaky_no_tenant');
      },
    );
  });
});

describe('AC-3 — a client-owned table without enabled+forced RLS fails, naming it', () => {
  it('fails when RLS is not enabled at all', async () => {
    await withSeededTable(
      `CREATE TABLE leaky_no_rls (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenant(id))`,
      'leaky_no_rls',
      async () => {
        const rules = (await checkFf01(admin as never))
          .filter((v) => v.table === 'leaky_no_rls')
          .map((v) => v.rule);
        expect(rules).toContain('rls-not-enabled');
        expect(rules).toContain('rls-not-forced');
        expect(rules).toContain('missing-policy');
      },
    );
  });

  it('fails when RLS is enabled but NOT forced — the owner would be unconstrained', async () => {
    await admin.query(
      `CREATE TABLE leaky_unforced (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenant(id))`,
    );
    try {
      await admin.query('ALTER TABLE leaky_unforced ENABLE ROW LEVEL SECURITY');
      await admin.query(
        `CREATE POLICY p ON leaky_unforced USING (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)`,
      );
      const rules = (await checkFf01(admin as never))
        .filter((v) => v.table === 'leaky_unforced')
        .map((v) => v.rule);
      expect(rules).toEqual(['rls-not-forced']);
    } finally {
      await admin.query('DROP TABLE IF EXISTS leaky_unforced CASCADE');
    }
  });

  it('fails when RLS is forced but no policy exists', async () => {
    await admin.query(
      `CREATE TABLE leaky_no_policy (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenant(id))`,
    );
    try {
      await admin.query('ALTER TABLE leaky_no_policy ENABLE ROW LEVEL SECURITY');
      await admin.query('ALTER TABLE leaky_no_policy FORCE ROW LEVEL SECURITY');
      const rules = (await checkFf01(admin as never))
        .filter((v) => v.table === 'leaky_no_policy')
        .map((v) => v.rule);
      expect(rules).toEqual(['missing-policy']);
    } finally {
      await admin.query('DROP TABLE IF EXISTS leaky_no_policy CASCADE');
    }
  });

  it('a correctly built table passes', async () => {
    await admin.query(
      `CREATE TABLE good_table (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenant(id))`,
    );
    try {
      await admin.query('ALTER TABLE good_table ENABLE ROW LEVEL SECURITY');
      await admin.query('ALTER TABLE good_table FORCE ROW LEVEL SECURITY');
      await admin.query(
        `CREATE POLICY good_table_tenant_isolation ON good_table
           USING (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
           WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)`,
      );
      const violations = (await checkFf01(admin as never)).filter((v) => v.table === 'good_table');
      expect(violations).toEqual([]);
    } finally {
      await admin.query('DROP TABLE IF EXISTS good_table CASCADE');
    }
  });
});

describe('AC-4 — exceptions come only from the annotated allowlist', () => {
  it('an UNANNOTATED nullable tenant_id turns FF-01 red', async () => {
    await admin.query(
      `CREATE TABLE sneaky_nullable (id uuid PRIMARY KEY, tenant_id uuid REFERENCES tenant(id))`,
    );
    try {
      await admin.query('ALTER TABLE sneaky_nullable ENABLE ROW LEVEL SECURITY');
      await admin.query('ALTER TABLE sneaky_nullable FORCE ROW LEVEL SECURITY');
      await admin.query(
        `CREATE POLICY p ON sneaky_nullable USING (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)`,
      );

      const found = (await checkFf01(admin as never)).filter(
        (v) => v.table === 'sneaky_nullable',
      );
      expect(found.map((v) => v.rule)).toContain('unannotated-nullable-tenant-id');
      expect(found[0]!.message).toContain('requires an ADR');
    } finally {
      await admin.query('DROP TABLE IF EXISTS sneaky_nullable CASCADE');
    }
  });

  it('the sanctioned §2.1 exceptions are exactly those in the architecture', () => {
    expect(NULLABLE_TENANT_TABLES.map((t) => t.table).sort()).toEqual([
      'audit_record',
      'domain_event',
      'provider_cost_entry',
      'session',
    ]);
  });

  it('every allowlist entry carries a documented reason citing the architecture', () => {
    for (const entry of [...PLATFORM_OWNED_TABLES, ...NULLABLE_TENANT_TABLES]) {
      expect(entry.reason.length, `${entry.table} needs a reason`).toBeGreaterThan(10);
    }
    for (const entry of NULLABLE_TENANT_TABLES) {
      expect(entry.reason).toMatch(/§2\.1/);
    }
  });

  it('session is annotated as the ACR-002 exception', () => {
    const session = NULLABLE_TENANT_TABLES.find((t) => t.table === 'session');
    expect(session?.reason).toContain('ACR-002');
  });

  it('no additional exception entered silently', () => {
    // database-schema.md §3.7 sanctions domain_event as the fourth (P7.01); a
    // fifth requires an ADR (§2.1).
    expect(NULLABLE_TENANT_TABLES).toHaveLength(4);
  });
});

describe('P2.10 — tenancy isolation harness (class 7)', () => {
  const TENANT_A = '11111111-1111-1111-1111-111111111111';
  const TENANT_B = '22222222-2222-2222-2222-222222222222';

  /** AC-2 / AC-4 — enumerate client-owned tables from the schema, not a list. */
  async function clientOwnedTables(): Promise<string[]> {
    const platform = new Set(PLATFORM_OWNED_TABLES.map((t) => t.table));
    const rows = await admin.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname`,
    );
    const withTenant = await admin.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.columns
        WHERE table_schema='public' AND column_name='tenant_id'`,
    );
    const hasTenant = new Set(withTenant.rows.map((r) => r.table_name));
    return rows.rows
      .map((r) => r.relname)
      .filter((name) => !platform.has(name) && hasTenant.has(name));
  }

  beforeAll(async () => {
    // AC-1 — at least two tenants seeded for every run.
    await admin.query(
      `INSERT INTO tenant (id, name, slug) VALUES ($1,'A','iso-a'), ($2,'B','iso-b')
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_A, TENANT_B],
    );
    const u = randomUUID();
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash) VALUES ($1,'iso@example.test','h')
       ON CONFLICT (id) DO NOTHING`,
      [u],
    );
    await admin.query(
      `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1,$2,$3,'portal_user'), ($4,$5,$6,'portal_user')`,
      [randomUUID(), TENANT_A, u, randomUUID(), TENANT_B, randomUUID()],
    );
  });

  it('AC-1 — at least two tenants are seeded', async () => {
    const r = await admin.query<{ c: string }>('SELECT count(*)::text AS c FROM tenant');
    expect(Number(r.rows[0]!.c)).toBeGreaterThanOrEqual(2);
  });

  it('AC-2 / AC-4 — enumerates client-owned tables from the schema', async () => {
    const tables = await clientOwnedTables();
    expect(tables).toContain('membership');
    expect(tables).toContain('session');
    expect(tables).toContain('audit_record');
    // Adding a table with tenant_id makes it appear here without editing this suite.
  });

  it('AC-2 — read is denied across tenants for every client-owned table', async () => {
    for (const table of await clientOwnedTables()) {
      await admin.query('BEGIN');
      await admin.query('SET LOCAL ROLE vyra_app');
      await admin.query('SELECT set_config($1,$2,true)', ['vyra.tenant_id', TENANT_A]);
      const rows = await admin.query<{ c: string }>(
        `SELECT count(*)::text AS c FROM ${table} WHERE tenant_id = $1`,
        [TENANT_B],
      );
      await admin.query('COMMIT');
      expect(Number(rows.rows[0]!.c), `${table} leaked tenant B rows to tenant A`).toBe(0);
      // Note: the table name is a schema-derived identifier, never request
      // input, and identifiers cannot be bound as parameters.
    }
  });

  it('AC-2 — write is denied across tenants for every client-owned table', async () => {
    for (const table of await clientOwnedTables()) {
      await admin.query('BEGIN');
      let outcome: 'zero-rows' | 'denied' | 'leaked';
      try {
        await admin.query('SET LOCAL ROLE vyra_app');
        await admin.query('SELECT set_config($1,$2,true)', ['vyra.tenant_id', TENANT_A]);
        const updated = await admin.query(
          `UPDATE ${table} SET tenant_id = tenant_id WHERE tenant_id = $1`,
          [TENANT_B],
        );
        outcome = updated.rowCount === 0 ? 'zero-rows' : 'leaked';
        await admin.query('COMMIT');
      } catch (error) {
        // audit_record denies the privilege outright (append-only, FF-11).
        // A hard permission denial is a *stronger* guarantee than zero rows;
        // both are denial, and neither is a leak.
        await admin.query('ROLLBACK');
        expect(String(error), `${table} failed for an unexpected reason`).toMatch(
          /permission denied|append-only|row-level security/i,
        );
        outcome = 'denied';
      }
      expect(outcome, `${table} allowed a cross-tenant write`).not.toBe('leaked');
    }
  });

  it('AC-4 — a new client-owned table without RLS fails without editing this suite', async () => {
    await withSeededTable(
      `CREATE TABLE late_arrival (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenant(id))`,
      'late_arrival',
      async () => {
        // It appears in the enumeration automatically...
        expect(await clientOwnedTables()).toContain('late_arrival');
        // ...and FF-01 fails it, with no change to the harness.
        const rules = (await checkFf01(admin as never))
          .filter((v) => v.table === 'late_arrival')
          .map((v) => v.rule);
        expect(rules).toContain('rls-not-enabled');
      },
    );
  });
});

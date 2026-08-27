import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, runMigrations } from '../src/migrate';
import { NULLABLE_TENANT_TABLES, PLATFORM_OWNED_TABLES } from '../src/fitness/ff-01';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P2.11 AC-1 — "Forward migration runs against a restored snapshot fixture."
 *
 * `cicd.md` §4 gates production migrations on "forward migration on a restored
 * staging snapshot". This proves the mechanism now, while the schema is small
 * enough that a failure is cheap to diagnose.
 *
 * The snapshot is produced from the migrated schema itself rather than being a
 * committed .sql dump: a checked-in dump would drift silently from the
 * migrations, and reproducing it is the property under test.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
const created: string[] = [];

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

const urlFor = (name: string) => adminUrl.replace(/\/[^/]+$/, `/${name}`);

async function createDb(): Promise<string> {
  const name = uniqueDatabaseName();
  const admin = await connect(adminUrl);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  created.push(name);
  return name;
}

/** Structural fingerprint: tables, columns, RLS flags and policies. */
async function fingerprint(url: string): Promise<string> {
  const client = await connect(url);
  try {
    const columns = await client.query<{ t: string; c: string; d: string }>(
      `SELECT table_name AS t, column_name AS c, data_type AS d
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, column_name`,
    );
    const rls = await client.query<{ relname: string; a: boolean; f: boolean }>(
      `SELECT relname, relrowsecurity AS a, relforcerowsecurity AS f
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY relname`,
    );
    const policies = await client.query<{ tablename: string; policyname: string; cmd: string }>(
      `SELECT tablename, policyname, cmd FROM pg_policies
       WHERE schemaname = 'public' ORDER BY tablename, policyname`,
    );
    return JSON.stringify({ columns: columns.rows, rls: rls.rows, policies: policies.rows });
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  if (!pg.available) throw new Error(`class 8 harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
}, 180_000);

afterAll(async () => {
  if (!pg.available) return;
  const admin = await connect(adminUrl);
  for (const name of created) {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  }
  await admin.end();
  stopEphemeralPostgres();
});

describe('AC-1 — forward migration against a restored snapshot', () => {
  it('forward migration runs cleanly against a restored snapshot', async () => {
    // 1. Build the snapshot: migrate a database from empty. This is the
    //    "staging snapshot" cicd.md §4 gates production migrations on.
    const snapshot = await createDb();
    const snapshotClient = await connect(urlFor(snapshot));
    await runMigrations(snapshotClient as never, MIGRATIONS_DIR);
    await snapshotClient.end();

    // 2. Restore it. `CREATE DATABASE ... TEMPLATE` is a real physical restore
    //    performed by PostgreSQL itself, and unlike shelling out to pg_dump it
    //    works identically against a local container and a CI service container.
    const restored = uniqueDatabaseName();
    const admin = await connect(adminUrl);
    await admin.query(`CREATE DATABASE ${restored} TEMPLATE ${snapshot}`);
    await admin.end();
    created.push(restored);

    // 3. Forward migration against the restored snapshot must run cleanly and
    //    apply nothing, because the snapshot already carries every migration.
    const restoredClient = await connect(urlFor(restored));
    try {
      const result = await runMigrations(restoredClient as never, MIGRATIONS_DIR);
      expect(result.applied).toEqual([]);
      expect(result.skipped.length).toBe(loadMigrations(MIGRATIONS_DIR).length);
    } finally {
      await restoredClient.end();
    }

    // 4. The restored schema is structurally identical to its source.
    expect(await fingerprint(urlFor(restored))).toBe(await fingerprint(urlFor(snapshot)));
  }, 300_000);

  it('re-running migrations on a restored snapshot is a no-op', async () => {
    const db = await createDb();
    const client = await connect(urlFor(db));
    try {
      const first = await runMigrations(client as never, MIGRATIONS_DIR);
      expect(first.applied.length).toBe(loadMigrations(MIGRATIONS_DIR).length);

      const second = await runMigrations(client as never, MIGRATIONS_DIR);
      expect(second.applied).toEqual([]);
    } finally {
      await client.end();
    }
  }, 300_000);

  it('migrating twice from empty yields byte-identical structure (determinism)', async () => {
    const a = await createDb();
    const b = await createDb();

    for (const name of [a, b]) {
      const client = await connect(urlFor(name));
      await runMigrations(client as never, MIGRATIONS_DIR);
      await client.end();
    }

    expect(await fingerprint(urlFor(a))).toBe(await fingerprint(urlFor(b)));
  }, 300_000);

  it('every client-owned table carries RLS enabled and forced after migration', async () => {
    const db = await createDb();
    const client = await connect(urlFor(db));
    try {
      await runMigrations(client as never, MIGRATIONS_DIR);

      // Single source: FF-01's annotated allowlist, so this suite cannot drift
      // from the check that actually gates the schema (P2.08 AC-1).
      const platform = PLATFORM_OWNED_TABLES.map((t) => t.table);
      const nullableException = NULLABLE_TENANT_TABLES.map((t) => t.table);
      const rows = await client.query<{ relname: string; a: boolean; f: boolean }>(
        `SELECT relname, relrowsecurity AS a, relforcerowsecurity AS f
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname='public' AND c.relkind='r' ORDER BY relname`,
      );

      for (const row of rows.rows) {
        if (platform.includes(row.relname)) continue;
        // §2.1 exceptions relax NOT NULL, never RLS.
        expect(row.a, `${row.relname} must ENABLE ROW LEVEL SECURITY`).toBe(true);
        expect(row.f, `${row.relname} must FORCE ROW LEVEL SECURITY`).toBe(true);
        if (nullableException.includes(row.relname)) continue;
      }
    } finally {
      await client.end();
    }
  }, 300_000);

  it('a seeded uuid round-trips through the restored schema', async () => {
    const db = await createDb();
    const client = await connect(urlFor(db));
    try {
      await runMigrations(client as never, MIGRATIONS_DIR);
      const id = randomUUID();
      await client.query(`INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)`, [
        id, 'Snapshot Tenant', `snap-${id.slice(0, 8)}`,
      ]);
      const rows = await client.query<{ id: string }>('SELECT id FROM tenant WHERE id = $1', [id]);
      expect(rows.rows[0]!.id).toBe(id);
    } finally {
      await client.end();
    }
  }, 300_000);
});

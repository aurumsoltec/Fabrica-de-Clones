import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { loadMigrations, runMigrations, MIGRATIONS_TABLE } from '../src/migrate';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P2.02 verification gate — "Class 8 migration tests green; role privileges
 * asserted in an integration test."
 *
 * Class 8 (`testing-strategy.md` §1). These run against a real PostgreSQL: role
 * privileges, BYPASSRLS and ownership are database semantics that a mock cannot
 * establish.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
let dbName: string;
let dbUrl: string;

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

beforeAll(async () => {
  if (!pg.available) throw new Error(`class 8 harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;

  // A fresh database per run: migrations must be provable from nothing.
  dbName = uniqueDatabaseName();
  const admin = await connect(adminUrl);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
}, 180_000);

afterAll(async () => {
  if (!pg.available) return;
  const admin = await connect(adminUrl);
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  stopEphemeralPostgres();
});

describe('AC-4 — deterministic ordering and idempotent re-application', () => {
  it('loads migrations in lexicographic ordinal order', () => {
    const migrations = loadMigrations(MIGRATIONS_DIR);
    expect(migrations.length).toBeGreaterThan(0);
    const ids = migrations.map((m) => m.id);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('applies cleanly against an empty database (AC-2)', async () => {
    const client = await connect(dbUrl);
    try {
      const result = await runMigrations(client as never, MIGRATIONS_DIR);
      expect(result.applied.length).toBeGreaterThan(0);
      expect(result.skipped).toEqual([]);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('re-running an applied migration is a no-op (AC-4)', async () => {
    const client = await connect(dbUrl);
    try {
      const result = await runMigrations(client as never, MIGRATIONS_DIR);
      expect(result.applied).toEqual([]);
      expect(result.skipped.length).toBeGreaterThan(0);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('exports the ledger table name it actually writes to', () => {
    expect(MIGRATIONS_TABLE).toBe('vyra_migration');
  });

  it('records each migration with a checksum', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ id: string; checksum: string }>(
        'SELECT id, checksum FROM vyra_migration ORDER BY id',
      );
      expect(rows.rows.length).toBe(loadMigrations(MIGRATIONS_DIR).length);
      for (const row of rows.rows) expect(row.checksum).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('refuses to re-apply a migration that was edited after being applied', async () => {
    const client = await connect(dbUrl);
    try {
      // Simulate an edited migration by corrupting the recorded checksum.
      const first = loadMigrations(MIGRATIONS_DIR)[0]!;
      await client.query('UPDATE vyra_migration SET checksum = $1 WHERE id = $2', [
        'deadbeef'.repeat(8),
        first.id,
      ]);

      await expect(runMigrations(client as never, MIGRATIONS_DIR)).rejects.toThrow(
        /modified after being applied/,
      );

      await client.query('UPDATE vyra_migration SET checksum = $1 WHERE id = $2', [
        first.checksum,
        first.id,
      ]);
    } finally {
      await client.end();
    }
  }, 120_000);
});

describe('AC-1 — the vyra_migrator / vyra_app role split', () => {
  it('both roles exist', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ rolname: string }>(
        "SELECT rolname FROM pg_roles WHERE rolname IN ('vyra_migrator','vyra_app') ORDER BY rolname",
      );
      expect(rows.rows.map((r) => r.rolname)).toEqual(['vyra_app', 'vyra_migrator']);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('vyra_app does NOT have BYPASSRLS — RLS must apply to it', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ rolbypassrls: boolean; rolsuper: boolean }>(
        "SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = 'vyra_app'",
      );
      expect(rows.rows[0]!.rolbypassrls).toBe(false);
      expect(rows.rows[0]!.rolsuper).toBe(false);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('vyra_migrator does not silently carry BYPASSRLS either', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ rolbypassrls: boolean }>(
        "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'vyra_migrator'",
      );
      expect(rows.rows[0]!.rolbypassrls).toBe(false);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('vyra_app cannot create objects in the public schema (DML only)', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ has: boolean }>(
        "SELECT has_schema_privilege('vyra_app', 'public', 'CREATE') AS has",
      );
      expect(rows.rows[0]!.has, 'vyra_app must not hold CREATE on public').toBe(false);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('vyra_app can use the public schema', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ has: boolean }>(
        "SELECT has_schema_privilege('vyra_app', 'public', 'USAGE') AS has",
      );
      expect(rows.rows[0]!.has).toBe(true);
    } finally {
      await client.end();
    }
  }, 120_000);

  it('pgvector and citext are installed (ADR-0007)', async () => {
    const client = await connect(dbUrl);
    try {
      const rows = await client.query<{ extname: string }>(
        "SELECT extname FROM pg_extension WHERE extname IN ('vector','citext') ORDER BY extname",
      );
      expect(rows.rows.map((r) => r.extname)).toEqual(['citext', 'vector']);
    } finally {
      await client.end();
    }
  }, 120_000);
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, databaseUrlSchema, DATABASE_ROLES } from '../src/index';
import { startEphemeralPostgres, stopEphemeralPostgres } from './support/ephemeral-postgres';

/**
 * P2.01 AC-3 — "An integration test proves connectivity against an ephemeral
 * PostgreSQL instance."
 *
 * Class 2 (`testing-strategy.md` §1). This is the harness every later epic's
 * integration gate reuses.
 */

const pg = startEphemeralPostgres();
let database: ReturnType<typeof createDatabase> | undefined;

beforeAll(() => {
  if (!pg.available) {
    throw new Error(`class 2 harness unavailable: ${pg.reason}`);
  }
  database = createDatabase({ url: pg.adminUrl, role: 'vyra_app', applicationName: 'vyra-class2' });
}, 120_000);

afterAll(async () => {
  await database?.close();
  stopEphemeralPostgres();
});

describe('P2.01 — connection management', () => {
  it('connects to a real PostgreSQL and round-trips a query (AC-3)', async () => {
    await expect(database!.ping()).resolves.toBe(true);
  }, 60_000);

  it('reports the server is PostgreSQL 16 or newer (ADR-0007)', async () => {
    const result = await database!.pool.query<{ server_version: string }>('SHOW server_version');
    const major = Number.parseInt(result.rows[0]!.server_version.split('.')[0]!, 10);
    expect(major).toBeGreaterThanOrEqual(16);
  }, 60_000);

  it('pgvector is available (ADR-0007)', async () => {
    const result = await database!.pool.query<{ name: string }>(
      "SELECT name FROM pg_available_extensions WHERE name = 'vector'",
    );
    expect(result.rows[0]?.name).toBe('vector');
  }, 60_000);

  it('the pool is the only sanctioned connection source (AC-1)', () => {
    expect(database!.pool).toBeDefined();
    expect(database!.role).toBe('vyra_app');
    expect(DATABASE_ROLES).toEqual(['vyra_migrator', 'vyra_app']);
  });

  it('close() is idempotent', async () => {
    const second = createDatabase({ url: pg.adminUrl, role: 'vyra_app' });
    await second.close();
    await expect(second.close()).resolves.toBeUndefined();
  }, 60_000);
});

describe('P2.01 — connection string validation', () => {
  it('rejects a non-postgres URL', () => {
    expect(databaseUrlSchema.safeParse('mysql://localhost/db').success).toBe(false);
    expect(databaseUrlSchema.safeParse('').success).toBe(false);
  });

  it('accepts postgres:// and postgresql://', () => {
    expect(databaseUrlSchema.safeParse('postgres://h/d').success).toBe(true);
    expect(databaseUrlSchema.safeParse('postgresql://h/d').success).toBe(true);
  });

  it('never echoes the URL in a validation error — it carries a password', () => {
    const url = 'mysql://user:hunter2@host/db';
    const result = databaseUrlSchema.safeParse(url);
    expect(result.success).toBe(false);
    if (!result.success) {
      const rendered = JSON.stringify(result.error.issues);
      expect(rendered).not.toContain('hunter2');
    }
  });
});

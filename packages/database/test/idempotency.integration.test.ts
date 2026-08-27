import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import {
  DEFAULT_IDEMPOTENCY_TTL_MS,
  IdempotencyKeyConflictError,
  withIdempotencyKey,
} from '../src/idempotency';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P7.05 verification gate — class 10 suite: every operation invoked twice
 * with the same key produces one effect (EX-P7-05a).
 *
 * AC-2 coverage note: `architecture.md` §7 lists eight idempotency surfaces;
 * five of them (voice synthesis, video render, usage commit, provider cost,
 * social publication, performance snapshot) key a unique index on a table
 * that doesn't exist until P8/P11/P13/P15. This suite proves the two
 * mechanisms that exist at P7 time — this generic `idempotency_key` table
 * (the "client mutation API" row) and `webhook_event`'s own unique index
 * (P7.06/P7.08's suite) — and the *mechanism* (DB-constraint + caught unique
 * violation) both share. Full eight-key coverage is a tracked gap for the
 * epics that add those tables, not a P7 debt.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  const dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Tenant A','idem-a')`, [
    TENANT_A,
  ]);

  db = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

describe('AC-1 — uniqueness is a database constraint, not a prior read', () => {
  it('the table primary key is (key, actor_id, route)', async () => {
    const rows = await admin.query<{ attname: string }>(
      `SELECT a.attname FROM pg_index i
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
        WHERE i.indrelid = 'idempotency_key'::regclass AND i.indisprimary
        ORDER BY array_position(i.indkey, a.attnum)`,
    );
    expect(rows.rows.map((r) => r.attname)).toEqual(['key', 'actor_id', 'route']);
  });
});

describe('EX-P7-05a — the same key invoked twice runs the effect once', () => {
  it('sequentially: the second call returns the first call\'s outcome, unexecuted', async () => {
    const key = randomUUID();
    let effectCalls = 0;

    const runOnce = () =>
      withTenant(db, { tenantId: TENANT_A }, (tx) =>
        withIdempotencyKey(
          tx,
          { key, actorId: 'user-1', route: 'POST /content', requestHash: 'hash-a' },
          async () => {
            effectCalls += 1;
            return { id: 'created-1', attempt: effectCalls };
          },
        ),
      );

    const first = await runOnce();
    const second = await runOnce();

    expect(effectCalls).toBe(1);
    expect(second).toEqual(first);
    expect(second).toEqual({ id: 'created-1', attempt: 1 });
  });

  it('concurrently: two simultaneous callers still produce exactly one effect', async () => {
    const key = randomUUID();
    let effectCalls = 0;

    const runOnce = () =>
      withTenant(db, { tenantId: TENANT_A }, (tx) =>
        withIdempotencyKey(
          tx,
          { key, actorId: 'user-2', route: 'POST /content', requestHash: 'hash-b' },
          async () => {
            effectCalls += 1;
            // Hold the transaction open briefly so the concurrent caller's
            // INSERT genuinely blocks on ours, rather than racing to finish first.
            await new Promise((resolve) => setTimeout(resolve, 200));
            return { id: 'created-2' };
          },
        ),
      );

    const [a, b] = await Promise.all([runOnce(), runOnce()]);

    expect(effectCalls).toBe(1);
    expect(a).toEqual({ id: 'created-2' });
    expect(b).toEqual({ id: 'created-2' });
  });

  it('a different actor with the same key is a distinct effect (key scoped to actor + route)', async () => {
    const key = randomUUID();
    let effectCalls = 0;
    const effect = async () => {
      effectCalls += 1;
      return { call: effectCalls };
    };

    await withTenant(db, { tenantId: TENANT_A }, (tx) =>
      withIdempotencyKey(tx, { key, actorId: 'user-3', route: 'POST /content', requestHash: 'h' }, effect),
    );
    await withTenant(db, { tenantId: TENANT_A }, (tx) =>
      withIdempotencyKey(tx, { key, actorId: 'user-4', route: 'POST /content', requestHash: 'h' }, effect),
    );

    expect(effectCalls).toBe(2);
  });
});

describe('conflict — the same key reused for a materially different request', () => {
  it('throws IdempotencyKeyConflictError rather than silently replaying', async () => {
    const key = randomUUID();
    await withTenant(db, { tenantId: TENANT_A }, (tx) =>
      withIdempotencyKey(
        tx,
        { key, actorId: 'user-5', route: 'POST /content', requestHash: 'original-hash' },
        async () => ({ id: 'x' }),
      ),
    );

    await expect(
      withTenant(db, { tenantId: TENANT_A }, (tx) =>
        withIdempotencyKey(
          tx,
          { key, actorId: 'user-5', route: 'POST /content', requestHash: 'different-hash' },
          async () => ({ id: 'y' }),
        ),
      ),
    ).rejects.toThrow(IdempotencyKeyConflictError);
  });
});

describe('AC-4 — records carry a retention horizon', () => {
  it('expires_at is set from the default TTL when none is given', async () => {
    const key = randomUUID();
    const before = Date.now();
    await withTenant(db, { tenantId: TENANT_A }, (tx) =>
      withIdempotencyKey(tx, { key, actorId: 'user-6', route: 'POST /content', requestHash: 'h' }, async () => ({})),
    );

    const row = await admin.query<{ expires_at: Date }>(
      `SELECT expires_at FROM idempotency_key WHERE key = $1`,
      [key],
    );
    const expiresAtMs = new Date(row.rows[0]!.expires_at).getTime();
    expect(expiresAtMs).toBeGreaterThan(before + DEFAULT_IDEMPOTENCY_TTL_MS - 5_000);
    expect(expiresAtMs).toBeLessThan(before + DEFAULT_IDEMPOTENCY_TTL_MS + 60_000);
  });

  it('a custom ttlMs is honoured', async () => {
    const key = randomUUID();
    const before = Date.now();
    await withTenant(db, { tenantId: TENANT_A }, (tx) =>
      withIdempotencyKey(
        tx,
        { key, actorId: 'user-7', route: 'POST /content', requestHash: 'h', ttlMs: 60_000 },
        async () => ({}),
      ),
    );

    const row = await admin.query<{ expires_at: Date }>(
      `SELECT expires_at FROM idempotency_key WHERE key = $1`,
      [key],
    );
    const expiresAtMs = new Date(row.rows[0]!.expires_at).getTime();
    expect(expiresAtMs).toBeGreaterThan(before + 55_000);
    expect(expiresAtMs).toBeLessThan(before + 65_000);
  });
});

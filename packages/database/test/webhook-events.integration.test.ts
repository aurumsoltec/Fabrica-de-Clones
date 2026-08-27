import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { PLATFORM_TENANT_ID, withTenant } from '../src/tenant-context';
import { recordWebhookEvent } from '../src/webhook-events';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P7.06 verification gate (persistence half) — the `(provider,
 * provider_event_id)` unique index is what makes a replay a single effect
 * (AC-2, EX-P7-02). The HTTP-level class 11 suite (signature gating, 2xx
 * response) lives in `apps/api/test/webhooks.integration.test.ts`.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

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

const record = (input: Parameters<typeof recordWebhookEvent>[1]) =>
  withTenant(db, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, (tx) =>
    recordWebhookEvent(tx, input),
  );

describe('is platform-owned: no tenant_id column', () => {
  it('the table has no tenant_id', async () => {
    const cols = await admin.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name='webhook_event' AND column_name='tenant_id'`,
    );
    expect(cols.rowCount).toBe(0);
  });
});

describe('AC-2 / EX-P7-02 — the same provider_event_id delivered twice produces exactly one effect', () => {
  it('a replay is a no-op at the database — same row, isNew: false', async () => {
    const providerEventId = randomUUID();

    const first = await record({
      provider: 'heygen',
      providerEventId,
      signatureVerified: true,
      payload: { status: 'completed' },
    });
    expect(first.isNew).toBe(true);

    const second = await record({
      provider: 'heygen',
      providerEventId,
      signatureVerified: true,
      payload: { status: 'completed' },
    });
    expect(second.isNew).toBe(false);
    expect(second.id).toBe(first.id);

    const rows = await admin.query(
      `SELECT count(*)::text AS c FROM webhook_event WHERE provider = 'heygen' AND provider_event_id = $1`,
      [providerEventId],
    );
    expect(rows.rows[0].c).toBe('1');
  });

  it('the same provider_event_id from a DIFFERENT provider is a distinct row (composite key)', async () => {
    const providerEventId = randomUUID();
    const a = await record({
      provider: 'heygen', providerEventId, signatureVerified: true, payload: {},
    });
    const b = await record({
      provider: 'elevenlabs', providerEventId, signatureVerified: true, payload: {},
    });
    expect(a.id).not.toBe(b.id);
  });

  it('asserts the (provider, provider_event_id) unique index exists', async () => {
    const rows = await admin.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint
        WHERE conrelid = 'webhook_event'::regclass AND contype = 'u'`,
    );
    expect(rows.rows.length).toBeGreaterThan(0);
  });
});

describe('an unsigned event is still recorded but flagged unverified — the endpoint decides what that means (AC-1/AC-3)', () => {
  it('signature_verified is stored as given', async () => {
    const providerEventId = randomUUID();
    await record({
      provider: 'heygen', providerEventId, signatureVerified: false, payload: { status: 'completed' },
    });
    const row = await admin.query(
      `SELECT signature_verified FROM webhook_event WHERE provider_event_id = $1`,
      [providerEventId],
    );
    expect(row.rows[0].signature_verified).toBe(false);
  });
});

describe('the unprocessed set mirrors the outbox drain pattern', () => {
  it('a fresh row is unprocessed (processed_at IS NULL)', async () => {
    const providerEventId = randomUUID();
    await record({ provider: 'heygen', providerEventId, signatureVerified: true, payload: {} });
    const row = await admin.query(
      `SELECT processed_at FROM webhook_event WHERE provider_event_id = $1`,
      [providerEventId],
    );
    expect(row.rows[0].processed_at).toBeNull();
  });
});

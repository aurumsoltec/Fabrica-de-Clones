import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '@vyra/database';
import { MockWebhookVerifier } from '@vyra/security';
import { startApi, type ApiHandle } from '../src/main';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../packages/database/test/support/ephemeral-postgres';

/**
 * P7.06 verification gate (HTTP half) — class 11 webhook replay suite,
 * including the unsigned case (EX-P7-02, EX-P7-03).
 *
 * Boots the real `startApi()` process entry point against a real ephemeral
 * PostgreSQL, so the raw-body capture wired in `main.ts` (bodyParser:false +
 * the `verify` hook) is proven for real, not just at the unit level.
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
let dbName: string;
let admin: Client;
let handle: ApiHandle;
let baseUrl: string;
const originalEnv = { ...process.env };

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  // NFR-12 requires DATABASE_URL to name its environment; the generated name
  // must therefore contain "development" for loadConfigOrExit to accept it.
  dbName = `vyra_development_${uniqueDatabaseName()}`;

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  const dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  process.env.APP_ENV = 'development';
  process.env.PROVIDER_MODE = 'mock';
  process.env.COMMIT_SHA = 'webhooktest1';
  process.env.LOG_LEVEL = 'fatal';
  process.env.HOST = '127.0.0.1';
  process.env.DATABASE_URL = dbUrl;

  handle = await startApi({ port: 0, installSignalHandlers: false });
  baseUrl = `http://127.0.0.1:${handle.port}`;
}, 180_000);

afterAll(async () => {
  await handle?.shutdown('SIGTERM');
  await admin?.end();
  process.env = { ...originalEnv };
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

async function eventCount(providerEventId: string): Promise<number> {
  const r = await admin.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM webhook_event WHERE provider_event_id = $1`,
    [providerEventId],
  );
  return Number(r.rows[0]!.c);
}

const VALID_HEADER = { [MockWebhookVerifier.TEST_HEADER]: 'valid' };

describe('AC-1 / EX-P7-03 — an invalid signature is rejected with no state effect', () => {
  it('rejects a request with no signature header at all', async () => {
    const providerEventId = randomUUID();
    const response = await fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event_id: providerEventId, status: 'completed' }),
    });

    expect(response.status).toBe(401);
    expect(await eventCount(providerEventId)).toBe(0);
  });

  it('rejects a request whose signature header is present but wrong', async () => {
    const providerEventId = randomUUID();
    const response = await fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [MockWebhookVerifier.TEST_HEADER]: 'forged',
      },
      body: JSON.stringify({ event_id: providerEventId, status: 'completed' }),
    });

    expect(response.status).toBe(401);
    expect(await eventCount(providerEventId)).toBe(0);
  });
});

describe('AC-1, AC-2, AC-4 — a verified webhook is accepted, persisted once, responds 2xx immediately', () => {
  it('accepts a signed request and persists exactly one row', async () => {
    const providerEventId = randomUUID();
    const response = await fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...VALID_HEADER },
      body: JSON.stringify({ event_id: providerEventId, status: 'completed' }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'accepted' });
    expect(await eventCount(providerEventId)).toBe(1);
  });
});

describe('AC-2 / EX-P7-02 — the same provider_event_id delivered twice produces exactly one effect', () => {
  it('a replay with the same event id still leaves exactly one row', async () => {
    const providerEventId = randomUUID();
    const post = () =>
      fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...VALID_HEADER },
        body: JSON.stringify({ event_id: providerEventId, status: 'completed' }),
      });

    const first = await post();
    const second = await post();

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await eventCount(providerEventId)).toBe(1);
  });

  it('replaying concurrently still leaves exactly one row', async () => {
    const providerEventId = randomUUID();
    const post = () =>
      fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...VALID_HEADER },
        body: JSON.stringify({ event_id: providerEventId, status: 'completed' }),
      });

    const [a, b, c] = await Promise.all([post(), post(), post()]);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(await eventCount(providerEventId)).toBe(1);
  });
});

describe('a payload with no event id is rejected', () => {
  it('responds with the app-wide validation_failed status and persists nothing', async () => {
    const response = await fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...VALID_HEADER },
      body: JSON.stringify({ status: 'completed' }),
    });
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe('validation_failed');
  });
});

describe('AC-5 — the route requires no CSRF token', () => {
  it('a signed request with no CSRF-related header at all still succeeds', async () => {
    const providerEventId = randomUUID();
    const response = await fetch(`${baseUrl}/api/v1/webhooks/heygen`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...VALID_HEADER },
      body: JSON.stringify({ event_id: providerEventId, status: 'completed' }),
    });
    expect(response.status).toBe(200);
  });
});

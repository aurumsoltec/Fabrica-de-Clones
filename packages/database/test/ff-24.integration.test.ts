import { Client } from 'pg';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { checkWebhookEventUniqueIndex } from '../src/fitness/ff-24';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P7.08 verification gate (live-schema half) — the `(provider,
 * provider_event_id)` unique index actually exists on the migrated schema,
 * and the check turns red when it is dropped.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
let dbName: string;
let admin: Client;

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

describe('FF-24 (live-schema half) is green on the migrated schema', () => {
  it('reports no violation', async () => {
    expect(await checkWebhookEventUniqueIndex(admin as never)).toEqual([]);
  });
});

describe('a dropped unique constraint turns FF-24 red', () => {
  it('reports missing-unique-index', async () => {
    await admin.query('ALTER TABLE webhook_event DROP CONSTRAINT webhook_event_provider_event_idx');
    try {
      const violations = await checkWebhookEventUniqueIndex(admin as never);
      expect(violations.map((v) => v.rule)).toEqual(['missing-unique-index']);
    } finally {
      await admin.query(
        'ALTER TABLE webhook_event ADD CONSTRAINT webhook_event_provider_event_idx UNIQUE (provider, provider_event_id)',
      );
    }
  });
});

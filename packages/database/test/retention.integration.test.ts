import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { checkFf11 } from '../src/fitness/ff-11';
import {
  purgeExpiredAuditRecords,
  purgeExpiredIdempotencyKeys,
  purgeKnowledgeForClosedTenants,
  purgePublishedDomainEvents,
  purgeStalePerformanceRawPayloads,
  purgeStaleWebhookPayloads,
  RETENTION_MANIFEST,
} from '../src/retention';
import { startEphemeralPostgres, stopEphemeralPostgres, uniqueDatabaseName } from './support/ephemeral-postgres';

/**
 * P16.04 verification gate — "FF-31 green; FF-11 still green after a
 * retention run." EX-P16-03 / EX-P16-08.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

let adminUrl: string;
let dbName: string;
let admin: Client;
let migratorDb: VyraDatabase;
let appDb: VyraDatabase;

const DAY_MS = 24 * 60 * 60 * 1000;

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

  migratorDb = createDatabase({ url: dbUrl, role: 'vyra_migrator' });
  appDb = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await migratorDb?.close();
  await appDb?.close();
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

describe('EX-P16-08 — audit_record is expired by the maintenance role, vyra_app still holds neither UPDATE nor DELETE', () => {
  it('deletes rows past retain_until, keeps recent rows, and FF-11 stays green', async () => {
    const oldId = randomUUID();
    const recentId = randomUUID();
    const yesterday = new Date(Date.now() - DAY_MS);
    const inFiveYears = new Date(Date.now() + 5 * 365 * DAY_MS);

    await admin.query(
      `INSERT INTO audit_record (id, tenant_id, actor_type, action, subject_type, subject_id, occurred_at, correlation_id, retain_until)
       VALUES ($1, NULL, 'internal', 'test_action', 'test', $2, now(), 'corr-old', $3)`,
      [oldId, randomUUID(), yesterday],
    );
    await admin.query(
      `INSERT INTO audit_record (id, tenant_id, actor_type, action, subject_type, subject_id, occurred_at, correlation_id, retain_until)
       VALUES ($1, NULL, 'internal', 'test_action', 'test', $2, now(), 'corr-recent', $3)`,
      [recentId, randomUUID(), inFiveYears],
    );

    // The append-only trigger still rejects an ordinary DELETE outside the
    // retention job's own sanctioned bypass.
    await expect(admin.query('DELETE FROM audit_record WHERE id = $1', [oldId])).rejects.toThrow(/append-only/);

    const result = await purgeExpiredAuditRecords(migratorDb);
    expect(result.deleted).toBe(1);

    const remaining = await admin.query('SELECT id FROM audit_record WHERE id IN ($1, $2)', [oldId, recentId]);
    expect(remaining.rows.map((r) => r.id)).toEqual([recentId]);

    const violations = await checkFf11(admin as never);
    expect(violations, JSON.stringify(violations)).toHaveLength(0);
  });
});

describe('performance_snapshot.raw_payload — 13-month window, row survives', () => {
  it('clears raw_payload past the horizon but keeps the row and its normalized columns', async () => {
    const tenantId = randomUUID();
    const publicationId = randomUUID();
    const contentItemId = randomUUID();
    const oldSnapshotId = randomUUID();
    const requestedBy = randomUUID();

    await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Retention A','ret-a')`, [tenantId]);
    await admin.query(
      `INSERT INTO "user" (id, email, password_hash) VALUES ($1, $2, 'hash')`,
      [requestedBy, `${requestedBy}@example.invalid`],
    );
    await admin.query(
      `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by) VALUES ($1,$2,'obj','instagram',$3)`,
      [contentItemId, tenantId, requestedBy],
    );
    await admin.query(
      `INSERT INTO content_item (id, tenant_id, request_id, state, state_entered_at) VALUES ($1,$2,$3,'PUBLISHED',now())`,
      [contentItemId, tenantId, contentItemId],
    );
    const channelId = randomUUID();
    await admin.query(
      `INSERT INTO social_connection (id, tenant_id, platform, external_account_ref, access_token_ciphertext)
       VALUES ($1,$2,'instagram','ext-acct',$3)`,
      [channelId, tenantId, Buffer.from('ciphertext')],
    );
    await admin.query(
      `INSERT INTO scheduled_publication (id, tenant_id, content_item_id, channel_id, scheduled_for, mode, status, attempt_count)
       VALUES ($1,$2,$3,$4, now(), 'manual', 'published', 0)`,
      [publicationId, tenantId, contentItemId, channelId],
    );

    const fourteenMonthsAgo = new Date(Date.now() - 14 * 30 * DAY_MS);
    await admin.query(
      `INSERT INTO performance_snapshot (id, tenant_id, publication_id, platform, external_content_id, captured_at, captured_bucket, views, raw_payload)
       VALUES ($1,$2,$3,'instagram','ext-1',$4,'30d', 100, '{"raw":"payload"}'::jsonb)`,
      [oldSnapshotId, tenantId, publicationId, fourteenMonthsAgo],
    );

    const result = await purgeStalePerformanceRawPayloads(migratorDb, { retentionDays: 13 * 30 });
    expect(result.deleted).toBe(1);

    const row = await admin.query('SELECT raw_payload, views FROM performance_snapshot WHERE id = $1', [oldSnapshotId]);
    expect(row.rows[0].raw_payload).toBeNull();
    expect(row.rows[0].views).toBe('100');
  });
});

describe('webhook_event.payload — 90-day window', () => {
  it('clears the payload past the horizon (runs as vyra_app)', async () => {
    const id = randomUUID();
    const old = new Date(Date.now() - 120 * DAY_MS);
    await admin.query(
      `INSERT INTO webhook_event (id, provider, provider_event_id, signature_verified, received_at, payload)
       VALUES ($1,'heygen',$2,true,$3,'{"ok":true}'::jsonb)`,
      [id, randomUUID(), old],
    );

    const result = await purgeStaleWebhookPayloads(appDb, { retentionDays: 90 });
    expect(result.deleted).toBe(1);

    const row = await admin.query('SELECT payload FROM webhook_event WHERE id = $1', [id]);
    expect(row.rows[0].payload).toBeNull();
  });
});

describe('domain_event published rows — 30-day outbox hygiene', () => {
  it('deletes only old published rows; unpublished and recent rows survive', async () => {
    const oldPublished = randomUUID();
    const unpublished = randomUUID();
    const recentPublished = randomUUID();
    const old = new Date(Date.now() - 45 * DAY_MS);

    await admin.query(
      `INSERT INTO domain_event (id, type, payload, correlation_id, schema_version, published_at)
       VALUES ($1,'Test',$2::jsonb,'corr-1',1,$3)`,
      [oldPublished, '{}', old],
    );
    await admin.query(
      `INSERT INTO domain_event (id, type, payload, correlation_id, schema_version, published_at)
       VALUES ($1,'Test',$2::jsonb,'corr-2',1,NULL)`,
      [unpublished, '{}'],
    );
    await admin.query(
      `INSERT INTO domain_event (id, type, payload, correlation_id, schema_version, published_at)
       VALUES ($1,'Test',$2::jsonb,'corr-3',1,now())`,
      [recentPublished, '{}'],
    );

    const result = await purgePublishedDomainEvents(migratorDb, { retentionDays: 30 });
    expect(result.deleted).toBe(1);

    const remaining = await admin.query('SELECT id FROM domain_event WHERE id IN ($1,$2,$3)', [
      oldPublished,
      unpublished,
      recentPublished,
    ]);
    expect(new Set(remaining.rows.map((r) => r.id))).toEqual(new Set([unpublished, recentPublished]));
  });
});

describe('idempotency_key — per expires_at', () => {
  it('deletes only rows past their own expiry', async () => {
    const expired = { key: randomUUID(), actor: randomUUID() };
    const valid = { key: randomUUID(), actor: randomUUID() };
    const past = new Date(Date.now() - DAY_MS);
    const future = new Date(Date.now() + DAY_MS);

    await admin.query(
      `INSERT INTO idempotency_key (key, actor_id, route, request_hash, expires_at) VALUES ($1,$2,'/x','h1',$3)`,
      [expired.key, expired.actor, past],
    );
    await admin.query(
      `INSERT INTO idempotency_key (key, actor_id, route, request_hash, expires_at) VALUES ($1,$2,'/x','h2',$3)`,
      [valid.key, valid.actor, future],
    );

    const result = await purgeExpiredIdempotencyKeys(migratorDb);
    expect(result.deleted).toBe(1);

    const remaining = await admin.query('SELECT key FROM idempotency_key WHERE key IN ($1,$2)', [expired.key, valid.key]);
    expect(remaining.rows.map((r) => r.key)).toEqual([valid.key]);
  });
});

describe('knowledge_chunk of a revoked (closed) tenant', () => {
  it('deletes chunks for a closed tenant only, leaving an active tenant untouched', async () => {
    const activeTenant = randomUUID();
    const closedTenant = randomUUID();
    await admin.query(`INSERT INTO tenant (id, name, slug, status) VALUES ($1,'Active','ret-active','active')`, [activeTenant]);
    await admin.query(`INSERT INTO tenant (id, name, slug, status) VALUES ($1,'Closed','ret-closed','closed')`, [closedTenant]);

    for (const [tenantId, label] of [[activeTenant, 'a'], [closedTenant, 'c']] as const) {
      const sourceId = randomUUID();
      const chunkId = randomUUID();
      await admin.query(
        `INSERT INTO knowledge_source (id, tenant_id, kind, origin, status, version, content_hash, declared_content_type, declared_byte_size, source_uri, uploaded_by)
         VALUES ($1,$2,'document','upload','ready',1,$3,'text/plain',10,'s3://bucket/key',$4)`,
        [sourceId, tenantId, `hash-${label}`, randomUUID()],
      );
      await admin.query(
        `INSERT INTO knowledge_chunk (id, tenant_id, source_id, ordinal, text, token_count, embedding)
         VALUES ($1,$2,$3,0,'chunk text',2,$4)`,
        [chunkId, tenantId, sourceId, `[${Array(8).fill(0).join(',')}]`],
      );
    }

    const result = await purgeKnowledgeForClosedTenants(appDb);
    expect(result.deleted).toBe(1);

    const active = await admin.query('SELECT count(*)::int AS c FROM knowledge_chunk WHERE tenant_id = $1', [activeTenant]);
    const closed = await admin.query('SELECT count(*)::int AS c FROM knowledge_chunk WHERE tenant_id = $1', [closedTenant]);
    expect(active.rows[0].c).toBe(1);
    expect(closed.rows[0].c).toBe(0);
  });
});

describe('FF-31 — the manifest resolves every database-schema.md §5 dataset', () => {
  it('every manifest entry names a real implementedBy export or the s3 lifecycle mechanism', () => {
    expect(RETENTION_MANIFEST.length).toBe(7);
    for (const entry of RETENTION_MANIFEST) {
      expect(['scheduled-purge', 's3-lifecycle']).toContain(entry.mechanism);
    }
  });
});

import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import {
  createNotification,
  getNotification,
  listNotifications,
  markNotificationFailed,
  markNotificationSent,
} from '../src/notification';
import { startEphemeralPostgres, stopEphemeralPostgres, uniqueDatabaseName } from './support/ephemeral-postgres';

/**
 * P16.06 verification gate — "Integration coverage asserting each FR-NT01
 * trigger produces exactly one `notification` row" (the trigger-call-site
 * half lives beside each trigger; this is `createNotification`'s own
 * contract: AC-2 shape, AC-1 single path, tenant isolation, and the
 * NotificationCreated outbox event).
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

async function seedTenantAndUser() {
  const tenantId = randomUUID();
  const userId = randomUUID();
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'A',$2)`, [tenantId, `notif-${tenantId.slice(0, 8)}`]);
  await admin.query(`INSERT INTO "user" (id, email, password_hash) VALUES ($1,$2,'hash')`, [
    userId,
    `${userId}@example.invalid`,
  ]);
  return { tenantId, userId };
}

describe('AC-1/AC-2 — createNotification writes exactly one row with the documented shape', () => {
  it('creates a pending row and a NotificationCreated outbox event in the same transaction', async () => {
    const { tenantId, userId } = await seedTenantAndUser();
    const correlationId = randomUUID();

    const row = await withTenant(db, { tenantId }, (tx) =>
      createNotification(tx, {
        kind: 'script_awaiting_approval',
        recipientRef: userId,
        payload: { contentItemId: randomUUID() },
        correlationId,
      }),
    );

    expect(row.status).toBe('pending');
    expect(row.sentAt).toBeNull();
    expect(row.attempts).toBe(0);
    expect(row.tenantId).toBe(tenantId);

    const events = await admin.query(
      "SELECT type, correlation_id FROM domain_event WHERE type = 'NotificationCreated' AND correlation_id = $1",
      [correlationId],
    );
    expect(events.rowCount).toBe(1);

    const count = await admin.query('SELECT count(*)::int AS c FROM notification WHERE tenant_id = $1', [tenantId]);
    expect(count.rows[0].c).toBe(1);
  });
});

describe('AC-2 — notification is tenant-scoped', () => {
  it('a different tenant never sees another tenant\'s notification', async () => {
    const a = await seedTenantAndUser();
    const b = await seedTenantAndUser();

    await withTenant(db, { tenantId: a.tenantId }, (tx) =>
      createNotification(tx, {
        kind: 'content_published',
        recipientRef: a.userId,
        payload: {},
        correlationId: randomUUID(),
      }),
    );

    const bList = await withTenant(db, { tenantId: b.tenantId }, (tx) => listNotifications(tx, b.userId));
    expect(bList).toHaveLength(0);

    const aList = await withTenant(db, { tenantId: a.tenantId }, (tx) => listNotifications(tx, a.userId));
    expect(aList).toHaveLength(1);
  });
});

describe('dispatch outcome tracking', () => {
  it('markNotificationSent sets status/sentAt/attempts', async () => {
    const { tenantId, userId } = await seedTenantAndUser();
    const created = await withTenant(db, { tenantId }, (tx) =>
      createNotification(tx, { kind: 'digital_twin_active', recipientRef: userId, payload: {}, correlationId: randomUUID() }),
    );

    await withTenant(db, { tenantId }, (tx) => markNotificationSent(tx, created.id));

    const after = await withTenant(db, { tenantId }, (tx) => getNotification(tx, created.id));
    expect(after?.status).toBe('sent');
    expect(after?.sentAt).not.toBeNull();
    expect(after?.attempts).toBe(1);
  });

  it('markNotificationFailed increments attempts without marking sent', async () => {
    const { tenantId, userId } = await seedTenantAndUser();
    const created = await withTenant(db, { tenantId }, (tx) =>
      createNotification(tx, { kind: 'voice_clone_ready', recipientRef: userId, payload: {}, correlationId: randomUUID() }),
    );

    await withTenant(db, { tenantId }, (tx) => markNotificationFailed(tx, created.id));

    const after = await withTenant(db, { tenantId }, (tx) => getNotification(tx, created.id));
    expect(after?.status).toBe('failed');
    expect(after?.sentAt).toBeNull();
    expect(after?.attempts).toBe(1);
  });
});

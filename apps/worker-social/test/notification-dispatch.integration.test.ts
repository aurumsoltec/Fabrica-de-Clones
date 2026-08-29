import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createNotification,
  getNotification,
  runMigrations,
  withTenant,
  type PublishableDomainEvent,
  type VyraDatabase,
} from '@vyra/database';
import { MOCK_PORTS, type MockOptions } from '@vyra/providers';
import { createNotificationDispatchHandler } from '../src/social/notification-dispatch';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from '../../../packages/database/test/support/ephemeral-postgres';

/**
 * P16.06 AC-1/AC-3 — the `notification-send` handler's own contract: reads
 * the `NotificationCreated` event, calls `NotificationProvider.send`,
 * records the outcome. `consumeOnce`'s generic retry/DLQ mechanics are
 * `worker-harness.integration.test.ts`'s own proof (P7.04); this proves the
 * handler this queue actually runs.
 */

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', 'packages', 'database', 'migrations');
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
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'A',$2)`, [tenantId, `nd-${tenantId.slice(0, 8)}`]);
  await admin.query(`INSERT INTO "user" (id, email, password_hash) VALUES ($1,$2,'hash')`, [
    userId,
    `${userId}@example.invalid`,
  ]);
  return { tenantId, userId };
}

function eventFor(notificationId: string, kind: string, recipientRef: string, tenantId: string): PublishableDomainEvent {
  return {
    id: randomUUID(),
    tenantId,
    type: 'NotificationCreated',
    payload: { notificationId, kind, recipientRef },
    occurredAt: new Date(),
    correlationId: randomUUID(),
    causationId: null,
    schemaVersion: 1,
    attempts: 0,
  };
}

describe('AC-1/AC-3 — the notification-send handler dispatches through NotificationProvider', () => {
  it('a pending notification is sent and marked sent', async () => {
    const { tenantId, userId } = await seedTenantAndUser();
    const created = await withTenant(db, { tenantId }, (tx) =>
      createNotification(tx, {
        kind: 'script_awaiting_approval',
        recipientRef: userId,
        payload: { contentItemId: randomUUID() },
        correlationId: randomUUID(),
      }),
    );

    const sends: unknown[] = [];
    const provider = MOCK_PORTS.notification({
      scenario: 'success',
    } as MockOptions);
    const originalSend = provider.send.bind(provider);
    provider.send = async (request) => {
      sends.push(request);
      return originalSend(request);
    };

    const handler = createNotificationDispatchHandler(provider);
    await withTenant(db, { tenantId }, (tx) => handler(eventFor(created.id, created.kind, userId, tenantId), tx));

    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ channel: 'in_app', recipient: userId, templateId: 'script_awaiting_approval' });

    const after = await withTenant(db, { tenantId }, (tx) => getNotification(tx, created.id));
    expect(after?.status).toBe('sent');
    expect(after?.sentAt).not.toBeNull();
  });

  it('a provider failure rethrows for redelivery, leaving the row pending (AC-3: same retry/DLQ shape as every other queue)', async () => {
    const { tenantId, userId } = await seedTenantAndUser();
    const created = await withTenant(db, { tenantId }, (tx) =>
      createNotification(tx, {
        kind: 'content_published',
        recipientRef: userId,
        payload: {},
        correlationId: randomUUID(),
      }),
    );

    const provider = MOCK_PORTS.notification({ scenario: 'timeout' } as MockOptions);
    const handler = createNotificationDispatchHandler(provider);

    await expect(
      withTenant(db, { tenantId }, (tx) => handler(eventFor(created.id, created.kind, userId, tenantId), tx)),
    ).rejects.toThrow();

    // The whole transaction (including any write the handler attempted)
    // rolled back with the throw — the row is untouched, ready for redelivery.
    const after = await withTenant(db, { tenantId }, (tx) => getNotification(tx, created.id));
    expect(after?.status).toBe('pending');
    expect(after?.attempts).toBe(0);
  });

  it('an already-sent notification is a no-op (idempotent redelivery)', async () => {
    const { tenantId, userId } = await seedTenantAndUser();
    const created = await withTenant(db, { tenantId }, (tx) =>
      createNotification(tx, { kind: 'digital_twin_active', recipientRef: userId, payload: {}, correlationId: randomUUID() }),
    );
    const provider = MOCK_PORTS.notification();
    const handler = createNotificationDispatchHandler(provider);

    await withTenant(db, { tenantId }, (tx) => handler(eventFor(created.id, created.kind, userId, tenantId), tx));
    // Redelivery of the same event must not call the provider a second time.
    let callCount = 0;
    const originalSend = provider.send.bind(provider);
    provider.send = async (request) => {
      callCount += 1;
      return originalSend(request);
    };
    await withTenant(db, { tenantId }, (tx) => handler(eventFor(created.id, created.kind, userId, tenantId), tx));
    expect(callCount).toBe(0);
  });
});

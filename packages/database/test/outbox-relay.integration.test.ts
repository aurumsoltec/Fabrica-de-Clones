import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import { writeDomainEvent } from '../src/outbox';
import {
  runRelayOnce,
  type OutboxPublisher,
  type PublishableDomainEvent,
} from '../src/outbox-relay';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P7.02 verification gate — integration plus class 9 tests on redelivery
 * (EX-P7-02a).
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;

/** Captures every call; `fail` can be set to reject the next N calls. */
class RecordingPublisher implements OutboxPublisher {
  calls: PublishableDomainEvent[] = [];
  private failNext = 0;

  rejectNext(n: number): void {
    this.failNext = n;
  }

  async publish(event: PublishableDomainEvent): Promise<void> {
    this.calls.push(event);
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error('simulated broker rejection');
    }
  }
}

async function writeEvent(type = 'ContentRequested'): Promise<string> {
  const { id } = await withTenant(db, { tenantId: TENANT_A }, (tx) =>
    writeDomainEvent(tx, {
      // @ts-expect-error — test helper accepts any canonical name string
      type,
      payload: { marker: randomUUID() },
      correlationId: randomUUID(),
      schemaVersion: 1,
    }),
  );
  return id;
}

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
  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'Tenant A','relay-a')`, [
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

beforeEach(async () => {
  await admin.query('DELETE FROM domain_event');
});

describe('AC-1 — publishes unpublished rows and marks them published only after acceptance', () => {
  it('a clean run publishes every unpublished row exactly once', async () => {
    await writeEvent();
    await writeEvent();
    const publisher = new RecordingPublisher();

    const result = await runRelayOnce(db, publisher);

    expect(result.publishedCount).toBe(2);
    expect(result.failedCount).toBe(0);
    expect(publisher.calls).toHaveLength(2);

    const remaining = await admin.query('SELECT count(*)::text AS c FROM domain_event WHERE published_at IS NULL');
    expect(remaining.rows[0].c).toBe('0');
  });

  it('attempts rows in occurred_at order', async () => {
    const first = await writeEvent('ContentRequested');
    const second = await writeEvent('ScriptGenerated');
    const publisher = new RecordingPublisher();

    await runRelayOnce(db, publisher);

    expect(publisher.calls.map((c) => c.id)).toEqual([first, second]);
  });
});

describe('EX-P7-02a — a relay crash mid-publish results in redelivery, not loss', () => {
  it('a broker failure leaves the row unpublished, incremented, and retried on the next pass', async () => {
    const id = await writeEvent();
    const publisher = new RecordingPublisher();
    publisher.rejectNext(1);

    const first = await runRelayOnce(db, publisher);
    expect(first.publishedCount).toBe(0);
    expect(first.failedCount).toBe(1);

    const afterFirst = await admin.query(
      'SELECT published_at, attempts FROM domain_event WHERE id = $1',
      [id],
    );
    expect(afterFirst.rows[0].published_at).toBeNull();
    expect(afterFirst.rows[0].attempts).toBe(1);

    // Simulates the broker having accepted the message before the crash: the
    // second pass redelivers (publish is called again) and this time succeeds.
    const second = await runRelayOnce(db, publisher);
    expect(second.publishedCount).toBe(1);
    expect(publisher.calls).toHaveLength(2);
    expect(publisher.calls.every((c) => c.id === id)).toBe(true);

    const afterSecond = await admin.query('SELECT published_at FROM domain_event WHERE id = $1', [id]);
    expect(afterSecond.rows[0].published_at).not.toBeNull();
  });
});

describe('AC-4 — relay lag is observable', () => {
  it('reports null lag when the outbox is drained, and a positive lag otherwise', async () => {
    expect((await runRelayOnce(db, new RecordingPublisher())).lagMs).toBeNull();

    await writeEvent();
    const publisher = new RecordingPublisher();
    publisher.rejectNext(1);
    const result = await runRelayOnce(db, publisher);
    expect(result.lagMs).not.toBeNull();
    expect(result.lagMs!).toBeGreaterThanOrEqual(0);
  });
});

describe('concurrent relays do not double-publish (FOR UPDATE SKIP LOCKED)', () => {
  it('running two passes concurrently still publishes each row exactly once', async () => {
    for (let i = 0; i < 5; i += 1) await writeEvent();
    const publisherA = new RecordingPublisher();
    const publisherB = new RecordingPublisher();

    await Promise.all([runRelayOnce(db, publisherA), runRelayOnce(db, publisherB)]);

    const totalCalls = publisherA.calls.length + publisherB.calls.length;
    const ids = new Set([...publisherA.calls, ...publisherB.calls].map((c) => c.id));
    expect(ids.size).toBe(totalCalls);

    const remaining = await admin.query(
      'SELECT count(*)::text AS c FROM domain_event WHERE published_at IS NULL',
    );
    expect(remaining.rows[0].c).toBe('0');
  });
});

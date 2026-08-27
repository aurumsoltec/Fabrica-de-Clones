import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { PLATFORM_TENANT_ID, withTenant } from '../src/tenant-context';
import { DomainEventTenantMismatchError, writeDomainEvent } from '../src/outbox';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P7.01 verification gate — "Integration test asserting rollback produces no
 * outbox row" (EX-P7-01), plus AC-2/AC-3 shape and the RLS policy the relay
 * (P7.02) depends on.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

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

  await admin.query(
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'Tenant A','outbox-a'), ($2,'Tenant B','outbox-b')`,
    [TENANT_A, TENANT_B],
  );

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

async function countDomainEvents(): Promise<number> {
  const r = await admin.query<{ c: string }>('SELECT count(*)::text AS c FROM domain_event');
  return Number(r.rows[0]!.c);
}

describe('EX-P7-01 — a rolled-back transaction publishes no outbox row', () => {
  it('AC-1: rollback leaves zero rows', async () => {
    const before = await countDomainEvents();

    await expect(
      withTenant(db, { tenantId: TENANT_A }, async (tx) => {
        await writeDomainEvent(tx, {
          type: 'ContentRequested',
          payload: { foo: 'bar' },
          correlationId: randomUUID(),
          schemaVersion: 1,
        });
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    expect(await countDomainEvents()).toBe(before);
  });

  it('a committed transaction makes the row available to the relay', async () => {
    const before = await countDomainEvents();
    const correlationId = randomUUID();

    const { id } = await withTenant(db, { tenantId: TENANT_A }, (tx) =>
      writeDomainEvent(tx, {
        type: 'ScriptGenerated',
        payload: { scriptId: randomUUID() },
        correlationId,
        schemaVersion: 1,
      }),
    );

    expect(await countDomainEvents()).toBe(before + 1);

    const row = await admin.query(
      `SELECT tenant_id, type, correlation_id, causation_id, schema_version, published_at, attempts
         FROM domain_event WHERE id = $1`,
      [id],
    );
    // AC-2 — type, payload, tenant, correlation id and (unpublished) status.
    expect(row.rows[0]).toMatchObject({
      tenant_id: TENANT_A,
      type: 'ScriptGenerated',
      correlation_id: correlationId,
      causation_id: null,
      schema_version: 1,
      published_at: null,
      attempts: 0,
    });
  });
});

describe('AC-3 — the event type is validated against @vyra/contracts, not freeform', () => {
  it('rejects a name outside DOMAIN_EVENT_NAMES', async () => {
    await expect(
      withTenant(db, { tenantId: TENANT_A }, (tx) =>
        writeDomainEvent(tx, {
          // @ts-expect-error — deliberately invalid for the test
          type: 'NotARealEvent',
          payload: {},
          correlationId: randomUUID(),
          schemaVersion: 1,
        }),
      ),
    ).rejects.toThrow();
  });
});

describe('tenant scoping', () => {
  it('an explicit tenantId that differs from the transaction is rejected', async () => {
    await expect(
      withTenant(db, { tenantId: TENANT_A }, (tx) =>
        writeDomainEvent(tx, {
          type: 'ScriptGenerated',
          payload: {},
          correlationId: randomUUID(),
          schemaVersion: 1,
          tenantId: TENANT_B,
        }),
      ),
    ).rejects.toThrow(DomainEventTenantMismatchError);
  });

  it('tenant A cannot read tenant B rows in tenant scope', async () => {
    await withTenant(db, { tenantId: TENANT_B }, (tx) =>
      writeDomainEvent(tx, {
        type: 'ScriptGenerated',
        payload: {},
        correlationId: randomUUID(),
        schemaVersion: 1,
      }),
    );

    const count = await withTenant(db, { tenantId: TENANT_A }, async (tx) => {
      const r = await tx.client.query<{ c: string }>(
        `SELECT count(*)::text AS c FROM domain_event WHERE tenant_id = $1`,
        [TENANT_B],
      );
      return Number(r.rows[0]!.c);
    });
    expect(count).toBe(0);
  });

  it('platform scope sees every tenant\'s rows — the relay\'s cross-tenant drain', async () => {
    const seenTenants = await withTenant(
      db,
      { tenantId: PLATFORM_TENANT_ID, scope: 'platform' },
      async (tx) => {
        const r = await tx.client.query<{ tenant_id: string }>(
          `SELECT DISTINCT tenant_id FROM domain_event WHERE tenant_id IN ($1, $2)`,
          [TENANT_A, TENANT_B],
        );
        return r.rows.map((row) => row.tenant_id);
      },
    );
    expect(seenTenants.sort()).toEqual([TENANT_A, TENANT_B].sort());
  });
});

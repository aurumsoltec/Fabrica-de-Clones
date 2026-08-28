import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import { writeDomainEvent } from '../src/outbox';
import { consumeOnce, MISSING_TENANT_CONTEXT } from '../src/worker-harness';
import { createSqsClient } from '../src/queue/sqs-client';
import { ensureQueueTopology } from '../src/queue/topology';
import { getQueueAttributes, receiveMessages, sendMessage } from '../src/queue/messages';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';
import {
  startEphemeralLocalstack,
  stopEphemeralLocalstack,
  uniqueQueueName,
} from './support/ephemeral-localstack';

/**
 * P7.04 verification gate — "Class 7 isolation suite extended to worker
 * paths; class 9 green" (EX-P7-05).
 *
 * Proves a queued job runs inside `TenantContext` exactly as an HTTP request
 * would: same GUC, same cross-tenant denial, and — the property class 7 alone
 * cannot show — a message with no tenant id is rejected before the GUC is
 * ever set, rather than processed unscoped.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();
const ls = startEphemeralLocalstack();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let admin: Client;
let db: VyraDatabase;
const sqs = ls.available ? createSqsClient({ endpoint: ls.endpoint }) : undefined;

beforeAll(async () => {
  if (!pg.available) throw new Error(`postgres harness unavailable: ${pg.reason}`);
  if (!ls.available) throw new Error(`localstack harness unavailable: ${ls.reason}`);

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
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'Tenant A','wh-a'), ($2,'Tenant B','wh-b')`,
    [TENANT_A, TENANT_B],
  );

  db = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await admin?.end();
  if (pg.available) {
    const bootstrap = new Client({ connectionString: adminUrl });
    await bootstrap.connect();
    await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await bootstrap.end();
  }
  stopEphemeralPostgres();
  stopEphemeralLocalstack();
});

async function freshQueue() {
  const name = uniqueQueueName('wh');
  return ensureQueueTopology(sqs!, name as never, { visibilityTimeoutSeconds: 30, maxReceiveCount: 5 });
}

function domainEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    tenantId: TENANT_A,
    type: 'ContentRequested',
    payload: { marker: randomUUID() },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    causationId: null,
    schemaVersion: 1,
    attempts: 0,
    ...overrides,
  };
}

describe('AC-1 — a job runs inside TenantContext exactly as an HTTP request would', () => {
  it('the handler observes the tenant GUC set to the message tenantId', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    const event = domainEvent();
    await sendMessage(sqs!, queueUrl, event);

    let observedGuc: string | null = null;
    const outcome = await consumeOnce({
      db, client: sqs!, queueUrl, dlqUrl,
      handler: async (_event, tx) => {
        const r = await tx.client.query<{ v: string }>(`SELECT current_setting('vyra.tenant_id', true) AS v`);
        observedGuc = r.rows[0]!.v;
      },
    });

    expect(outcome.outcome).toBe('processed');
    expect(observedGuc).toBe(TENANT_A);
  }, 30_000);

  it("class 7 — the job cannot read another tenant's row from inside the handler", async () => {
    const { queueUrl, dlqUrl } = await freshQueue();

    // Seed a row that belongs to tenant B.
    await withTenant(db, { tenantId: TENANT_B }, (tx) =>
      writeDomainEvent(tx, {
        type: 'ScriptGenerated',
        payload: {},
        correlationId: randomUUID(),
        schemaVersion: 1,
      }),
    );

    const event = domainEvent({ tenantId: TENANT_A });
    await sendMessage(sqs!, queueUrl, event);

    let crossTenantCount = -1;
    await consumeOnce({
      db, client: sqs!, queueUrl, dlqUrl,
      handler: async (_event, tx) => {
        const r = await tx.client.query<{ c: string }>(
          `SELECT count(*)::text AS c FROM domain_event WHERE tenant_id = $1`,
          [TENANT_B],
        );
        crossTenantCount = Number(r.rows[0]!.c);
      },
    });

    expect(crossTenantCount).toBe(0);
  }, 30_000);

  it('successful processing deletes the message — no redelivery', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    await sendMessage(sqs!, queueUrl, domainEvent());
    await consumeOnce({ db, client: sqs!, queueUrl, dlqUrl, handler: async () => {} });

    const remaining = await receiveMessages(sqs!, queueUrl);
    expect(remaining).toHaveLength(0);
  }, 30_000);
});

describe('AC-2 — a message lacking tenant context is rejected, not processed with an unset GUC', () => {
  it('a message with no tenantId is dead-lettered and the handler is never called', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    const { tenantId: _drop, ...withoutTenant } = domainEvent();
    await sendMessage(sqs!, queueUrl, withoutTenant);

    let handlerCalled = false;
    const outcome = await consumeOnce({
      db, client: sqs!, queueUrl, dlqUrl,
      handler: async () => {
        handlerCalled = true;
      },
    });

    expect(outcome.outcome).toBe('rejected');
    expect(outcome.outcome === 'rejected' && outcome.reason).toBe(MISSING_TENANT_CONTEXT);
    expect(handlerCalled).toBe(false);

    const dlqMessages = await receiveMessages(sqs!, dlqUrl);
    expect(dlqMessages).toHaveLength(1);
    expect(dlqMessages[0]!.errorClass).toBe(MISSING_TENANT_CONTEXT);
  }, 30_000);

  it('a message with tenantId: null (a platform event) is also rejected — job handlers never run at platform scope', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    await sendMessage(sqs!, queueUrl, domainEvent({ tenantId: null }));

    let handlerCalled = false;
    const outcome = await consumeOnce({
      db, client: sqs!, queueUrl, dlqUrl,
      handler: async () => {
        handlerCalled = true;
      },
    });

    expect(outcome.outcome).toBe('rejected');
    expect(handlerCalled).toBe(false);
  }, 30_000);
});

describe('AC-3 — correlation identifiers propagate from the outbox into the job', () => {
  it('the handler receives the same correlationId and causationId the event carried', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    const correlationId = randomUUID();
    const causationId = randomUUID();
    await sendMessage(sqs!, queueUrl, domainEvent({ correlationId, causationId }));

    let seen: { correlationId?: string; causationId?: string | null } = {};
    await consumeOnce({
      db, client: sqs!, queueUrl, dlqUrl,
      handler: async (event) => {
        seen = { correlationId: event.correlationId, causationId: event.causationId };
      },
    });

    expect(seen.correlationId).toBe(correlationId);
    expect(seen.causationId).toBe(causationId);
  }, 30_000);
});

describe('a failing handler leaves the message for redelivery', () => {
  it('does not delete the message on handler failure', async () => {
    const { queueUrl, dlqUrl } = await freshQueue();
    await sendMessage(sqs!, queueUrl, domainEvent());

    const outcome = await consumeOnce({
      db, client: sqs!, queueUrl, dlqUrl,
      handler: async () => {
        throw new Error('handler exploded');
      },
    });

    expect(outcome.outcome).toBe('failed');
    // Visibility timeout is 30s in freshQueue(), so it is not yet redeliverable,
    // but it must not have been deleted: ApproximateNumberOfMessagesNotVisible
    // accounts for it.
    const attrs = await getQueueAttributes(sqs!, queueUrl, [
      'ApproximateNumberOfMessages',
      'ApproximateNumberOfMessagesNotVisible',
    ]);
    const total =
      Number(attrs.ApproximateNumberOfMessages ?? '0') +
      Number(attrs.ApproximateNumberOfMessagesNotVisible ?? '0');
    expect(total).toBe(1);
  }, 30_000);
});

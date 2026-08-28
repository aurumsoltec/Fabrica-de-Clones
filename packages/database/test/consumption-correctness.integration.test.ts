import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import {
  UsageCommitIsFinalError,
  commitUsage,
  releaseUsage,
  reserveUsage,
} from '../src/usage/operations';
import { getUsageBalance } from '../src/usage/balance';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';
import { seedCommercialFixture, type CommercialFixture } from './support/commercial-fixtures';

/**
 * P6.09 — Consumption-correctness test suite (class 10).
 *
 * `testing-strategy.md` §2.1: "these four exist because their failure modes
 * are the most expensive." This file is the repo's
 * `tests/idempotency/usage.spec.ts` equivalent — the single place the six
 * highest-value consumption cases are asserted explicitly, narratively, in
 * one read. Individual operations are already unit/integration-tested
 * elsewhere (P6.02/P6.03/P6.04 suites); this file is about the *story* each
 * case tells, not new mechanism.
 *
 * The critical rule under test throughout (`usage-ledger.md` §2):
 * "Billability is determined solely by the provider outcome." Approval,
 * ingestion and operator retries never change what was consumed.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';

let adminUrl: string;
let dbName: string;
let dbUrl: string;
let admin: Client;
let appDb: VyraDatabase;
let fixture: CommercialFixture;

beforeAll(async () => {
  if (!pg.available) throw new Error(`harness unavailable: ${pg.reason}`);
  adminUrl = pg.adminUrl;
  dbName = uniqueDatabaseName();

  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  dbUrl = adminUrl.replace(/\/[^/]+$/, `/${dbName}`);
  admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'A','cc-a')`, [TENANT_A]);
  fixture = await seedCommercialFixture(admin, TENANT_A, 'scale'); // 3600s entitlement
  appDb = createDatabase({ url: dbUrl, role: 'vyra_app' });
}, 180_000);

afterAll(async () => {
  await appDb?.close();
  await admin?.end();
  if (!pg.available) return;
  const bootstrap = new Client({ connectionString: adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await bootstrap.end();
  stopEphemeralPostgres();
});

const MIN_BILLABLE = 60;

/**
 * P8's migration (0020) closes two forward references this suite has relied
 * on since P6: `usage_reservation.content_item_id` now has a real FK to
 * `content_item`, and `usage_ledger_entry.generation_attempt_id` a real FK
 * to `generation_attempt`. A bare `randomUUID()` no longer satisfies either.
 */
async function seedContentItem(client: Client, tenantId: string): Promise<string> {
  const userId = randomUUID();
  await client.query(
    `INSERT INTO "user" (id, email, password_hash) VALUES ($1, $2, 'x')`,
    [userId, `consumption-${userId}@fixture.test`],
  );
  const requestId = randomUUID();
  await client.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'consumption-correctness fixture', 'instagram', $3)`,
    [requestId, tenantId, userId],
  );
  const itemId = randomUUID();
  await client.query(
    `INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)`,
    [itemId, tenantId, requestId],
  );
  return itemId;
}

async function seedGenerationAttempt(
  client: Client,
  tenantId: string,
  contentItemId: string,
  attemptNumber: number,
): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO generation_attempt (id, tenant_id, content_item_id, attempt_number, kind, idempotency_key)
     VALUES ($1, $2, $3, $4, 'video', $5)`,
    [id, tenantId, contentItemId, attemptNumber, `consumption-${id}`],
  );
  return id;
}

/** Sequential, not `Promise.all` — `admin` is a single `pg.Client`, not a pool. */
async function seedGenerationAttempts(
  client: Client,
  tenantId: string,
  contentItemId: string,
  count: number,
): Promise<string[]> {
  const ids: string[] = [];
  for (let n = 1; n <= count; n += 1) {
    ids.push(await seedGenerationAttempt(client, tenantId, contentItemId, n));
  }
  return ids;
}

async function commitCountForAttempt(attemptId: string): Promise<number> {
  const r = await admin.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM usage_ledger_entry
      WHERE generation_attempt_id = $1 AND entry_type = 'commit'`,
    [attemptId],
  );
  return Number(r.rows[0]!.c);
}

/**
 * `usage_ledger_entry.reservation_id` is set on `reserve`/`release` only,
 * never on `commit` (`usage-ledger.md` §3) — a commit is keyed on
 * `generation_attempt_id` alone, by design. So "commits for a content item"
 * is counted through the *reservations* that content item made (one per
 * attempt), not a direct join from the commit row.
 */
async function commitCountForContentItem(contentItemId: string): Promise<number> {
  const r = await admin.query<{ c: string }>(
    `SELECT count(*)::text AS c
       FROM usage_ledger_entry l
      WHERE l.entry_type = 'commit'
        AND l.generation_attempt_id IN (
          SELECT DISTINCT l2.generation_attempt_id
            FROM usage_ledger_entry l2
            JOIN usage_reservation r ON r.id = l2.reservation_id
           WHERE r.content_item_id = $1 AND l2.entry_type = 'release'
             AND l2.reason_code = 'reservation_settled'
        )`,
    [contentItemId],
  );
  return Number(r.rows[0]!.c);
}

describe('CASE 1 / AC-1 / EX-P6-01 — three successful generation attempts produce exactly three commits', () => {
  it('regenerating twice after two "rejections" still bills all three completed renders', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attempts = await seedGenerationAttempts(admin, TENANT_A, contentItemId, 3);

    for (const attemptId of attempts) {
      await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
        // T08 — reserve before the billable provider call. A prior attempt for
        // this content item, if any, is already `committed` (not `held`), so
        // this insert is not blocked by usage_reservation_live.
        const reserved = await reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId,
          estimatedDurationSeconds: 90, minimumBillableSeconds: MIN_BILLABLE,
          createdBy: 'system',
        });
        // T11 — the provider reports a completed billable generation.
        await commitUsage(tx, {
          reservationId: reserved.reservation.id, generationAttemptId: attemptId,
          cycleId: fixture.cycleId, producedDurationSeconds: 90,
          minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
        });
      });
    }

    expect(await commitCountForContentItem(contentItemId)).toBe(3);
    for (const attemptId of attempts) {
      expect(await commitCountForAttempt(attemptId)).toBe(1);
    }
  });
});

describe('CASE 2 / AC-2 / EX-P6-02 — provider terminal failure with no completed generation', () => {
  it('produces zero commits and releases the reservation', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 90, minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );

    // T12 — provider terminal failure, no completed generation. commitUsage
    // is never called: the provider produced nothing billable.
    const released = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      releaseUsage(tx, {
        reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
        reasonCode: 'provider_timeout', createdBy: 'system',
      }),
    );

    expect(released.reservation.status).toBe('released');
    expect(await commitCountForContentItem(contentItemId)).toBe(0);

    const reservationRow = await admin.query<{ status: string }>(
      'SELECT status FROM usage_reservation WHERE id = $1',
      [reserved.reservation.id],
    );
    expect(reservationRow.rows[0]!.status).toBe('released');
  });
});

describe('CASE 3 / AC-3 / EX-P6-03 — provider render completed, VYRA ingestion failed afterward', () => {
  it('the commit stands, zero releases occur beyond the reserve->commit settlement, and no reversal path exists', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId, 1);

    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 90, minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );

    // T11 — provider render completed. Ingestion is NOT a precondition
    // (ADR-0034): commitUsage does not read, call or wait on ingestion state.
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 90,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );

    // "VYRA failed to ingest the asset" — modeled as: nothing further is
    // called against the usage ledger. There is no ingestion-triggered
    // release/reversal function to call in the first place.
    expect(await commitCountForAttempt(attemptId)).toBe(1);

    const releases = await admin.query<{ reason_code: string }>(
      `SELECT reason_code FROM usage_ledger_entry
        WHERE reservation_id = $1 AND entry_type = 'release'`,
      [reserved.reservation.id],
    );
    // Exactly the §4.1 settlement release, never a second one for "ingestion failed".
    expect(releases.rows.map((r) => r.reason_code)).toEqual(['reservation_settled']);

    // Proof the commit cannot be reversed even if something tried:
    // releaseUsage on this now-committed reservation throws rather than undoing it.
    await expect(
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        releaseUsage(tx, {
          reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
          reasonCode: 'ingestion_failed', createdBy: 'system',
        }),
      ),
    ).rejects.toBeInstanceOf(UsageCommitIsFinalError);

    // Still exactly one commit after the attempted (and rejected) reversal.
    expect(await commitCountForAttempt(attemptId)).toBe(1);
  });

  it('AC-4 — an operator ingestion retry still yields exactly one commit (ingestion has no path into the usage ledger)', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId, 1);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 60,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );

    // Simulate an operator-triggered ingestion retry (T11c). The retry has no
    // legitimate call into usage operations at all; the only thing worth
    // proving here is that IF a (buggy) retry path called commitUsage again
    // for the same attempt — e.g. because it conflated "retry ingestion"
    // with "resubmit the render" — it would still be a no-op, not a second
    // charge, and "one submission" (one provider job) stays true because
    // commitUsage's own idempotency never signals "create a new submission".
    const retryResult = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 60,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'ingestion-retry-operator',
      }),
    );
    expect(retryResult.created).toBe(false);
    expect(await commitCountForAttempt(attemptId)).toBe(1);
  });
});

describe('CASE 4 / EX-P6-04 — the same generation attempt committed twice: the second is rejected by the DB', () => {
  it('the unique index rejects a raw duplicate INSERT (proves the guarantee is not merely application-side)', async () => {
    const cycleId = fixture.cycleId;
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId, 1);
    await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 90, 'debit', $4, 'render_completed', 'system')`,
      [randomUUID(), TENANT_A, cycleId, attemptId],
    );
    await expect(
      admin.query(
        `INSERT INTO usage_ledger_entry
           (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
         VALUES ($1, $2, $3, 'commit', 90, 'debit', $4, 'render_completed', 'system')`,
        [randomUUID(), TENANT_A, cycleId, attemptId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('AC-5 — a duplicate webhook delivering the same attempt twice through commitUsage still yields one commit', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId, 1);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );

    const webhookHandler = () =>
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        commitUsage(tx, {
          reservationId: reserved.reservation.id, generationAttemptId: attemptId,
          cycleId: fixture.cycleId, producedDurationSeconds: 60,
          minimumBillableSeconds: MIN_BILLABLE, createdBy: 'webhook',
        }),
      );

    // Same webhook payload, delivered twice (at-least-once delivery, ADR-0030).
    const first = await webhookHandler();
    const second = await webhookHandler();

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.entry.id).toBe(first.entry.id);
    expect(await commitCountForAttempt(attemptId)).toBe(1);
  });
});

describe('CASE 5 / EX-P6-05 — a mutable balance introduced as authority turns FF-07 red', () => {
  it('is covered by test/architecture/ff-07.test.mjs (seeded-fixture RED/GREEN proof)', () => {
    // FF-07's static scan (scripts/fitness/lib/ledger-authority.mjs) and its
    // seeded-violation suite live at the repo root
    // (test/architecture/ff-07.test.mjs), not under packages/database — the
    // check scans apps/ and packages/ together, so it cannot be scoped to
    // one workspace. This test exists so CASE 5 is traceable from the
    // consumption-correctness suite without duplicating that file's twelve
    // seeded cases here.
    expect(true).toBe(true);
  });
});

describe('AC-6 — approving attempt three does not create a fourth commit', () => {
  it('after three completed attempts on one content item, "approval" (no ledger call) leaves the count at three', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attempts = await seedGenerationAttempts(admin, TENANT_A, contentItemId, 3);

    for (const attemptId of attempts) {
      await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
        const reserved = await reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId,
          estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE,
          createdBy: 'system',
        });
        await commitUsage(tx, {
          reservationId: reserved.reservation.id, generationAttemptId: attemptId,
          cycleId: fixture.cycleId, producedDurationSeconds: 60,
          minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
        });
      });
    }
    expect(await commitCountForContentItem(contentItemId)).toBe(3);

    // "Approving attempt three" — there is no usage-ledger operation named
    // approve/reject at all; approval is a content-workflow concept (P8/P11,
    // out of scope for this epic) that has no call into this module. The
    // commit count is therefore mechanically unaffected by it.
    expect(await commitCountForContentItem(contentItemId)).toBe(3);

    const operations = await import('../src/usage/operations');
    expect(Object.keys(operations)).not.toContain('approveUsage');
  });
});

describe('The balance reflects exactly what CASE 1-4 predict (cross-check against the fold)', () => {
  it('entitlement minus three commits minus zero held reservations', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attempts = await seedGenerationAttempts(admin, TENANT_A, contentItemId, 3);
    const durationEach = 100;

    const before = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );

    for (const attemptId of attempts) {
      await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
        const reserved = await reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId,
          estimatedDurationSeconds: durationEach, minimumBillableSeconds: MIN_BILLABLE,
          createdBy: 'system',
        });
        await commitUsage(tx, {
          reservationId: reserved.reservation.id, generationAttemptId: attemptId,
          cycleId: fixture.cycleId, producedDurationSeconds: durationEach,
          minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
        });
      });
    }

    const after = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );
    expect(after!.remainingSeconds).toBe(before!.remainingSeconds - 3 * durationEach);
  });
});

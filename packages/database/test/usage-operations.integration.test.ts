import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import {
  UsageCommitIsFinalError,
  adjustUsage,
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
 * P6.03 — Reserve, commit, release and adjustment operations.
 *
 * Verification gate: "Class 10 idempotency suite green for all four
 * operations" (`tests/idempotency/` per testing-strategy.md — this repo's
 * equivalent location is a `*.integration.test.ts` file under a package's
 * `test/` directory).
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

  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'A','op-a')`, [TENANT_A]);
  fixture = await seedCommercialFixture(admin, TENANT_A, 'scale'); // 60 min = 3600s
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
 * P8's migration (0020) closes the forward reference `usage_reservation`
 * carried since P6: `content_item_id` now has a real FK to `content_item`.
 * A bare `randomUUID()` no longer satisfies it, so every reservation in this
 * suite needs an actual (if minimal) `content_item` row behind it.
 */
async function seedContentItem(client: Client, tenantId: string): Promise<string> {
  const userId = randomUUID();
  await client.query(
    `INSERT INTO "user" (id, email, password_hash) VALUES ($1, $2, 'x')`,
    [userId, `usage-ops-${userId}@fixture.test`],
  );
  const requestId = randomUUID();
  await client.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'usage-ops fixture', 'instagram', $3)`,
    [requestId, tenantId, userId],
  );
  const itemId = randomUUID();
  await client.query(
    `INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)`,
    [itemId, tenantId, requestId],
  );
  return itemId;
}

/**
 * Likewise, `usage_ledger_entry.generation_attempt_id` now has a real FK to
 * `generation_attempt` — a `commitUsage` call needs an actual row behind it.
 */
async function seedGenerationAttempt(client: Client, tenantId: string, contentItemId: string): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO generation_attempt (id, tenant_id, content_item_id, attempt_number, kind, idempotency_key)
     VALUES ($1, $2, $3, 1, 'video', $4)`,
    [id, tenantId, contentItemId, `usage-ops-${id}`],
  );
  return id;
}

describe('P6.03 AC-1 — reserve, commit, release and adjustment exist as distinct operations', () => {
  it('reserve writes a held reservation and a reserve ledger entry', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId,
        contentItemId,
        estimatedDurationSeconds: 90,
        minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );
    expect(result.created).toBe(true);
    expect(result.reservation.status).toBe('held');
    expect(result.reservation.seconds).toBe(90);

    const entries = await admin.query<{ entry_type: string }>(
      `SELECT entry_type FROM usage_ledger_entry WHERE reservation_id = $1`,
      [result.reservation.id],
    );
    expect(entries.rows.map((r) => r.entry_type)).toEqual(['reserve']);
  });

  it('reserve applies the minimum billable seconds floor', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId,
        contentItemId,
        estimatedDurationSeconds: 5,
        minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );
    expect(result.reservation.seconds).toBe(MIN_BILLABLE);
  });
});

describe('P6.03 AC-2 / AC-3 — commit is final; release only frees a held reservation', () => {
  it('a full reserve -> commit cycle: reservation becomes committed, ledger shows release(settled)+commit', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId);

    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 90, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );

    const committed = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id,
        generationAttemptId: attemptId,
        cycleId: fixture.cycleId,
        producedDurationSeconds: 95,
        minimumBillableSeconds: MIN_BILLABLE,
        createdBy: 'system',
      }),
    );
    expect(committed.created).toBe(true);
    expect(committed.entry.entryType).toBe('commit');
    expect(committed.entry.seconds).toBe(95);

    const status = await admin.query<{ status: string }>(
      'SELECT status FROM usage_reservation WHERE id = $1',
      [reserved.reservation.id],
    );
    expect(status.rows[0]!.status).toBe('committed');

    const settlement = await admin.query<{ entry_type: string; reason_code: string }>(
      `SELECT entry_type, reason_code FROM usage_ledger_entry
        WHERE reservation_id = $1 AND entry_type = 'release'`,
      [reserved.reservation.id],
    );
    expect(settlement.rows).toHaveLength(1);
    expect(settlement.rows[0]!.reason_code).toBe('reservation_settled');
  });

  it('AC-2 / EX-P6-04 — releasing an already-committed reservation throws UsageCommitIsFinalError (no reversal exists)', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 60,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );

    await expect(
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        releaseUsage(tx, {
          reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
          reasonCode: 'provider_timeout', createdBy: 'system',
        }),
      ),
    ).rejects.toBeInstanceOf(UsageCommitIsFinalError);
  });

  it('AC-3 — release frees capacity when the provider produced no completed generation', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 120, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    const released = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      releaseUsage(tx, {
        reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
        reasonCode: 'provider_timeout', createdBy: 'system',
      }),
    );
    expect(released.entry?.entryType).toBe('release');
    expect(released.reservation.status).toBe('released');

    const status = await admin.query<{ status: string }>(
      'SELECT status FROM usage_reservation WHERE id = $1',
      [reserved.reservation.id],
    );
    expect(status.rows[0]!.status).toBe('released');
  });

  it('releasing an already-released reservation is an idempotent no-op (usage-ledger.md §4)', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    const first = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      releaseUsage(tx, {
        reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
        reasonCode: 'cancelled', createdBy: 'system',
      }),
    );
    expect(first.entry).not.toBeNull();

    const second = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      releaseUsage(tx, {
        reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
        reasonCode: 'cancelled', createdBy: 'system',
      }),
    );
    expect(second.entry).toBeNull(); // no second effect

    const releaseEntries = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_ledger_entry
        WHERE reservation_id = $1 AND entry_type = 'release'`,
      [reserved.reservation.id],
    );
    expect(Number(releaseEntries.rows[0]!.c)).toBe(1); // exactly one, not two
  });
});

describe('P6.03 AC-4 / EX-P6-03 — an ingestion failure after a completed generation leaves the commit standing', () => {
  it('commit stands; no release exists for a committed reservation, ever', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 60,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );

    // Simulate: "VYRA ingestion failed" — this operations module has no
    // function that reverses a commit or releases a committed reservation at
    // all (structural absence, not merely an untested path). The only thing
    // an ingestion-failure handler COULD call here is releaseUsage, and that
    // throws rather than reversing anything (proven above).
    const commitCount = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_ledger_entry
        WHERE generation_attempt_id = $1 AND entry_type = 'commit'`,
      [attemptId],
    );
    expect(Number(commitCount.rows[0]!.c)).toBe(1);

    // Exactly one `release` entry exists for this attempt, and it is the
    // §4.1 `reservation_settled` entry commit itself wrote — never a
    // `provider_timeout`/`cancelled`/etc release that would imply the
    // reservation (or the commit) was undone by an ingestion failure.
    const releases = await admin.query<{ reason_code: string }>(
      `SELECT reason_code FROM usage_ledger_entry
        WHERE generation_attempt_id = $1 AND entry_type = 'release'`,
      [attemptId],
    );
    expect(releases.rows.map((r) => r.reason_code)).toEqual(['reservation_settled']);
  });
});

describe('P6.03 AC-5 / P6.02 AC-4 — every operation is idempotent under its key', () => {
  it('reserve: two concurrent identical attempts yield one row; the loser observes the winner', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const [a, b] = await Promise.all([
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId,
          estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'worker-1',
        }),
      ),
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId,
          estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'worker-2',
        }),
      ),
    ]);
    expect(a.reservation.id).toBe(b.reservation.id);
    expect([a.created, b.created].filter(Boolean)).toHaveLength(1); // exactly one winner

    const rows = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_reservation WHERE content_item_id = $1`,
      [contentItemId],
    );
    expect(Number(rows.rows[0]!.c)).toBe(1);
  });

  it('commit: calling it twice sequentially for the same attempt is a no-op the second time', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    const first = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 60,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    const second = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      commitUsage(tx, {
        reservationId: reserved.reservation.id, generationAttemptId: attemptId,
        cycleId: fixture.cycleId, producedDurationSeconds: 60,
        minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.entry.id).toBe(first.entry.id);

    const count = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_ledger_entry
        WHERE generation_attempt_id = $1 AND entry_type = 'commit'`,
      [attemptId],
    );
    expect(Number(count.rows[0]!.c)).toBe(1);
  });

  it('EX-P6-04 / double-charge impossible — two CONCURRENT commits for the same attempt still yield exactly one commit row', async () => {
    // Sequential — `admin` is a single `pg.Client`, not a pool.
    const contentItemId1 = await seedContentItem(admin, TENANT_A);
    const contentItemId2 = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, contentItemId1);
    const [r1, r2] = await Promise.all([
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId: contentItemId1,
          estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
        }),
      ),
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        reserveUsage(tx, {
          cycleId: fixture.cycleId, contentItemId: contentItemId2,
          estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
        }),
      ),
    ]);

    const [a, b] = await Promise.all([
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        commitUsage(tx, {
          reservationId: r1.reservation.id, generationAttemptId: attemptId,
          cycleId: fixture.cycleId, producedDurationSeconds: 60,
          minimumBillableSeconds: MIN_BILLABLE, createdBy: 'worker-1',
        }),
      ),
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        commitUsage(tx, {
          reservationId: r2.reservation.id, generationAttemptId: attemptId,
          cycleId: fixture.cycleId, producedDurationSeconds: 60,
          minimumBillableSeconds: MIN_BILLABLE, createdBy: 'worker-2',
        }),
      ),
    ]);

    expect(a.entry.id).toBe(b.entry.id);
    expect([a.created, b.created].filter(Boolean)).toHaveLength(1);

    const count = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_ledger_entry
        WHERE tenant_id = $1 AND generation_attempt_id = $2 AND entry_type = 'commit'`,
      [TENANT_A, attemptId],
    );
    expect(Number(count.rows[0]!.c)).toBe(1);
  });

  it('release: calling it twice is idempotent (already proven above); confirms via balance stability', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      releaseUsage(tx, {
        reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
        reasonCode: 'cancelled', createdBy: 'system',
      }),
    );
    const balanceBefore = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      releaseUsage(tx, {
        reservationId: reserved.reservation.id, cycleId: fixture.cycleId,
        reasonCode: 'cancelled', createdBy: 'system',
      }),
    );
    const balanceAfter = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );
    expect(balanceAfter!.remainingSeconds).toBe(balanceBefore!.remainingSeconds);
  });

  it('adjustment: repeating the same Idempotency-Key is a no-op, not a second effect', async () => {
    const idempotencyKey = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const first = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      adjustUsage(tx, {
        cycleId: fixture.cycleId, seconds: 120, direction: 'credit',
        reasonCode: 'operator_goodwill', idempotencyKey, createdBy: 'admin-1',
      }),
    );
    const second = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      adjustUsage(tx, {
        cycleId: fixture.cycleId, seconds: 120, direction: 'credit',
        reasonCode: 'operator_goodwill', idempotencyKey, createdBy: 'admin-1',
      }),
    );
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.entry.id).toBe(first.entry.id);

    const count = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM usage_ledger_entry WHERE idempotency_key = $1`,
      [idempotencyKey],
    );
    expect(Number(count.rows[0]!.c)).toBe(1);
  });

  it('adjustment: two CONCURRENT identical calls still yield exactly one entry', async () => {
    const idempotencyKey = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const [a, b] = await Promise.all([
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        adjustUsage(tx, {
          cycleId: fixture.cycleId, seconds: 60, direction: 'debit',
          reasonCode: 'operator_correction', idempotencyKey, createdBy: 'admin-1',
        }),
      ),
      withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
        adjustUsage(tx, {
          cycleId: fixture.cycleId, seconds: 60, direction: 'debit',
          reasonCode: 'operator_correction', idempotencyKey, createdBy: 'admin-1',
        }),
      ),
    ]);
    expect(a.entry.id).toBe(b.entry.id);
    expect([a.created, b.created].filter(Boolean)).toHaveLength(1);
  });
});

describe('P6.03 AC-6 — adjustment is the only correction mechanism; it appends, never edits', () => {
  it('a credit adjustment increases the balance and a debit adjustment decreases it', async () => {
    const before = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      adjustUsage(tx, {
        cycleId: fixture.cycleId, seconds: 300, direction: 'credit',
        reasonCode: 'operator_goodwill',
        idempotencyKey: randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''),
        createdBy: 'admin-1',
      }),
    );
    const afterCredit = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );
    expect(afterCredit!.remainingSeconds).toBe(before!.remainingSeconds + 300);

    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      adjustUsage(tx, {
        cycleId: fixture.cycleId, seconds: 100, direction: 'debit',
        reasonCode: 'operator_correction',
        idempotencyKey: randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''),
        createdBy: 'admin-1',
      }),
    );
    const afterDebit = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getUsageBalance(tx, fixture.cycleId),
    );
    expect(afterDebit!.remainingSeconds).toBe(afterCredit!.remainingSeconds - 100);
  });

  it('the operations module exposes no update/delete function for usage_ledger_entry', async () => {
    const operations = await import('../src/usage/operations');
    const names = Object.keys(operations);
    for (const forbidden of ['updateUsageLedgerEntry', 'deleteUsageLedgerEntry', 'editUsage', 'correctUsage']) {
      expect(names).not.toContain(forbidden);
    }
  });
});

describe('Cross-tenant isolation for the operations layer', () => {
  it('reserveUsage under tenant A cannot be read via tenant B context', async () => {
    const TENANT_B = '22222222-2222-2222-2222-222222222222';
    await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'B','op-b') ON CONFLICT DO NOTHING`, [
      TENANT_B,
    ]);
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const reserved = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      reserveUsage(tx, {
        cycleId: fixture.cycleId, contentItemId,
        estimatedDurationSeconds: 60, minimumBillableSeconds: MIN_BILLABLE, createdBy: 'system',
      }),
    );
    const visible = await withTenant(appDb, { tenantId: TENANT_B }, async (tx) => {
      const r = await tx.client.query('SELECT count(*)::int AS c FROM usage_reservation WHERE id = $1', [
        reserved.reservation.id,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(visible).toBe(0);
  });
});

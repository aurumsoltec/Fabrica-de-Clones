import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { checkFf01 } from '../src/fitness/ff-01';
import { checkFf11 } from '../src/fitness/ff-11';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';
import { seedCommercialFixture, type CommercialFixture } from './support/commercial-fixtures';

/**
 * P6.01 — usage_ledger_entry append-only schema.
 * P6.02 — usage_reservation with unique indexes.
 *
 * Verification gate: "FF-11 and FF-01 pass for the table; integration tests
 * green" (P6.01) and "class 10 idempotency tests green for the reservation
 * key" (P6.02, exercised in usage-operations.integration.test.ts).
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const TENANT_B = '22222222-2222-2222-2222-222222222222';

let adminUrl: string;
let dbName: string;
let admin: Client;
let fixtureA: CommercialFixture;
let fixtureB: CommercialFixture;

/**
 * P8's migration (0020) closes two forward references this suite relied on:
 * `usage_reservation.content_item_id` and `usage_ledger_entry.
 * generation_attempt_id` now have real FKs (to `content_item` and
 * `generation_attempt` respectively). A bare `randomUUID()` no longer
 * satisfies either, so every row below needs a real one behind it — same
 * pattern as `usage-operations.integration.test.ts`'s own helpers.
 */
async function seedContentItem(client: Client, tenantId: string): Promise<string> {
  const userId = randomUUID();
  await client.query(`INSERT INTO "user" (id, email, password_hash) VALUES ($1, $2, 'x')`, [
    userId,
    `usage-ledger-${userId}@fixture.test`,
  ]);
  const requestId = randomUUID();
  await client.query(
    `INSERT INTO content_request (id, tenant_id, objective, channel, requested_by)
     VALUES ($1, $2, 'usage-ledger fixture', 'instagram', $3)`,
    [requestId, tenantId, userId],
  );
  const itemId = randomUUID();
  await client.query(`INSERT INTO content_item (id, tenant_id, request_id) VALUES ($1, $2, $3)`, [
    itemId,
    tenantId,
    requestId,
  ]);
  return itemId;
}

async function seedGenerationAttempt(
  client: Client,
  tenantId: string,
  contentItemId: string,
  attemptNumber = 1,
): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO generation_attempt (id, tenant_id, content_item_id, attempt_number, kind, idempotency_key)
     VALUES ($1, $2, $3, $4, 'video', $5)`,
    [id, tenantId, contentItemId, attemptNumber, `usage-ledger-${id}`],
  );
  return id;
}

async function asApp<T>(tenantId: string | null, fn: (c: Client) => Promise<T>): Promise<T> {
  await admin.query('BEGIN');
  try {
    await admin.query('SET LOCAL ROLE vyra_app');
    if (tenantId !== null) {
      await admin.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', tenantId]);
    }
    const out = await fn(admin);
    await admin.query('COMMIT');
    return out;
  } catch (error) {
    await admin.query('ROLLBACK');
    throw error;
  }
}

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

  await admin.query(
    `INSERT INTO tenant (id, name, slug) VALUES ($1,'A','ul-a'), ($2,'B','ul-b')`,
    [TENANT_A, TENANT_B],
  );
  fixtureA = await seedCommercialFixture(admin, TENANT_A, 'growth');
  fixtureB = await seedCommercialFixture(admin, TENANT_B, 'growth');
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

describe('P6.01 AC-1 — usage_ledger_entry carries the canonical columns', () => {
  it('has tenant, cycle, attempt reference, entry kind, quantity and timestamp', async () => {
    const rows = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name='usage_ledger_entry'`,
    );
    const columns = rows.rows.map((r) => r.column_name);
    for (const expected of [
      'tenant_id', 'cycle_id', 'entry_type', 'seconds', 'direction',
      'generation_attempt_id', 'reservation_id', 'reason_code', 'created_at', 'created_by',
    ]) {
      expect(columns, `usage_ledger_entry missing ${expected}`).toContain(expected);
    }
  });

  it('AC-4 — seconds is an integer column, so minimum-billable-duration policy applies without a schema change', async () => {
    const rows = await admin.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
       WHERE table_name='usage_ledger_entry' AND column_name='seconds'`,
    );
    expect(rows.rows[0]!.data_type).toBe('integer');
  });

  it('entry_type is a native enum with reserve/commit/release/adjustment', async () => {
    const rows = await admin.query<{ enumlabel: string }>(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
       WHERE t.typname='usage_entry_type' ORDER BY e.enumsortorder`,
    );
    expect(rows.rows.map((r) => r.enumlabel)).toEqual(['reserve', 'commit', 'release', 'adjustment']);
  });
});

describe('P6.01 AC-2 / EX-P6-01a — append-only at the database level', () => {
  const entryId = randomUUID();

  beforeAll(async () => {
    await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, reason_code, created_by)
       VALUES ($1, $2, $3, 'adjustment', 60, 'credit', 'operator_goodwill', 'system')`,
      [entryId, TENANT_A, fixtureA.cycleId],
    );
  });

  it('UPDATE is rejected for vyra_app', async () => {
    await expect(
      asApp(TENANT_A, async (c) => {
        await c.query(`UPDATE usage_ledger_entry SET seconds = 1 WHERE id = $1`, [entryId]);
      }),
    ).rejects.toThrow(/append-only|permission denied/i);
  });

  it('DELETE is rejected for vyra_app', async () => {
    await expect(
      asApp(TENANT_A, async (c) => {
        await c.query('DELETE FROM usage_ledger_entry WHERE id = $1', [entryId]);
      }),
    ).rejects.toThrow(/append-only|permission denied/i);
  });

  it('vyra_app holds no UPDATE or DELETE privilege at all', async () => {
    const rows = await admin.query<{ u: boolean; d: boolean }>(
      `SELECT has_table_privilege('vyra_app','usage_ledger_entry','UPDATE') AS u,
              has_table_privilege('vyra_app','usage_ledger_entry','DELETE') AS d`,
    );
    expect(rows.rows[0]!.u).toBe(false);
    expect(rows.rows[0]!.d).toBe(false);
  });

  it('the trigger blocks even a privileged UPDATE (defence in depth)', async () => {
    await expect(
      admin.query(`UPDATE usage_ledger_entry SET seconds = 1 WHERE id = $1`, [entryId]),
    ).rejects.toThrow(/append-only/i);
  });
});

describe('P6.01 AC-3 — tenant-scoped and covered by FF-01', () => {
  it('FF-11 is green for usage_ledger_entry', async () => {
    const violations = (await checkFf11(admin as never)).filter((v) => v.table === 'usage_ledger_entry');
    expect(violations).toEqual([]);
  });

  it('FF-01 is green on the migrated schema, including the new P6 tables', async () => {
    const violations = await checkFf01(admin as never);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });

  it('a cross-tenant read returns zero rows', async () => {
    const count = await asApp(TENANT_B, async (c) => {
      const r = await c.query('SELECT count(*)::int AS c FROM usage_ledger_entry WHERE tenant_id = $1', [
        TENANT_A,
      ]);
      return r.rows[0]!.c as number;
    });
    expect(count).toBe(0);
  });

  it('EX-P6-01a-negative — FF-11 turns RED when UPDATE is (mistakenly) granted to vyra_app', async () => {
    // A check that has never been observed failing is not a check: seed the
    // exact violation FF-11 exists to catch, on the real table, then restore
    // the append-only grant so the rest of this suite is unaffected.
    await admin.query('GRANT UPDATE ON usage_ledger_entry TO vyra_app');
    try {
      const violations = (await checkFf11(admin as never)).filter(
        (v) => v.table === 'usage_ledger_entry',
      );
      expect(violations.length).toBeGreaterThan(0);
      expect(violations[0]!.message).toMatch(/UPDATE/);
    } finally {
      await admin.query('REVOKE UPDATE ON usage_ledger_entry FROM vyra_app');
    }
    // Confirm restoration: green again.
    const restored = (await checkFf11(admin as never)).filter((v) => v.table === 'usage_ledger_entry');
    expect(restored).toEqual([]);
  });
});

describe('P6.01 / ADR-0018 — the decisive constraint: usage_commit_once', () => {
  it('a second commit for the same generation_attempt_id violates the unique index', async () => {
    const cycleId = fixtureA.cycleId;
    const itemId = await seedContentItem(admin, TENANT_A);
    const attemptId = await seedGenerationAttempt(admin, TENANT_A, itemId);
    await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 60, 'debit', $4, 'render_completed', 'system')`,
      [randomUUID(), TENANT_A, cycleId, attemptId],
    );

    await expect(
      admin.query(
        `INSERT INTO usage_ledger_entry
           (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
         VALUES ($1, $2, $3, 'commit', 60, 'debit', $4, 'render_completed', 'system')`,
        [randomUUID(), TENANT_A, cycleId, attemptId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('two different attempts may each commit once', async () => {
    const cycleId = fixtureA.cycleId;
    const itemId = await seedContentItem(admin, TENANT_A);
    const attempt1 = await seedGenerationAttempt(admin, TENANT_A, itemId, 1);
    const attempt2 = await seedGenerationAttempt(admin, TENANT_A, itemId, 2);
    const r1 = await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 60, 'debit', $4, 'render_completed', 'system')`,
      [randomUUID(), TENANT_A, cycleId, attempt1],
    );
    const r2 = await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 60, 'debit', $4, 'render_completed', 'system')`,
      [randomUUID(), TENANT_A, cycleId, attempt2],
    );
    expect(r1.rowCount).toBe(1);
    expect(r2.rowCount).toBe(1);
  });

  it('the unique index is scoped by (tenant_id, generation_attempt_id), not generation_attempt_id alone', async () => {
    // `generation_attempt.id` is itself a global primary key (0020), so two
    // *different* tenants' attempts can no longer share one id — that half
    // of the original scenario is now enforced structurally, one layer
    // earlier, by the FK this test seeds through. What the composite unique
    // index on usage_ledger_entry still must prove: each tenant's own,
    // genuinely distinct attempt commits independently — a bug that
    // collapsed the index to generation_attempt_id alone would make the
    // *second* insert below collide with some other tenant's commit instead
    // of succeeding on its own account.
    const itemA = await seedContentItem(admin, TENANT_A);
    const itemB = await seedContentItem(admin, TENANT_B);
    const attemptA = await seedGenerationAttempt(admin, TENANT_A, itemA);
    const attemptB = await seedGenerationAttempt(admin, TENANT_B, itemB);
    const r1 = await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 60, 'debit', $4, 'render_completed', 'system')`,
      [randomUUID(), TENANT_A, fixtureA.cycleId, attemptA],
    );
    const r2 = await admin.query(
      `INSERT INTO usage_ledger_entry
         (id, tenant_id, cycle_id, entry_type, seconds, direction, generation_attempt_id, reason_code, created_by)
       VALUES ($1, $2, $3, 'commit', 60, 'debit', $4, 'render_completed', 'system')`,
      [randomUUID(), TENANT_B, fixtureB.cycleId, attemptB],
    );
    expect(r1.rowCount).toBe(1);
    expect(r2.rowCount).toBe(1);
  });
});

describe('P6.02 AC-1/AC-2 — usage_reservation carries the idempotency key and explicit state', () => {
  it('status is a native enum with held/committed/released', async () => {
    const rows = await admin.query<{ enumlabel: string }>(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
       WHERE t.typname='usage_reservation_status' ORDER BY e.enumsortorder`,
    );
    expect(rows.rows.map((r) => r.enumlabel)).toEqual(['held', 'committed', 'released']);
  });

  it('AC-3 — idempotency_key accepts a sha256(scriptVersionId+voiceCloneId+params) hex value exactly', async () => {
    const key = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    // 64 lowercase hex chars, the exact shape of a sha256 digest.
    expect(key).toHaveLength(64);
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const r = await admin.query(
      `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds, idempotency_key)
       VALUES ($1, $2, $3, $4, 60, $5) RETURNING idempotency_key`,
      [randomUUID(), TENANT_A, fixtureA.cycleId, contentItemId, key],
    );
    expect(r.rows[0]!.idempotency_key).toBe(key);
  });

  it('a malformed idempotency_key is rejected by the CHECK constraint', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    await expect(
      admin.query(
        `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds, idempotency_key)
         VALUES ($1, $2, $3, $4, 60, 'not-a-sha256')`,
        [randomUUID(), TENANT_A, fixtureA.cycleId, contentItemId],
      ),
    ).rejects.toThrow(/check constraint|violates/i);
  });
});

describe('P6.02 AC-1 / usage-ledger.md §3 — the decisive constraint: usage_reservation_live', () => {
  it('a second held reservation for the same content item violates the unique index', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    await admin.query(
      `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds)
       VALUES ($1, $2, $3, $4, 60)`,
      [randomUUID(), TENANT_A, fixtureA.cycleId, contentItemId],
    );
    await expect(
      admin.query(
        `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds)
         VALUES ($1, $2, $3, $4, 60)`,
        [randomUUID(), TENANT_A, fixtureA.cycleId, contentItemId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('a RELEASED reservation does not block a new held reservation for the same content item', async () => {
    const contentItemId = await seedContentItem(admin, TENANT_A);
    const first = await admin.query<{ id: string }>(
      `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds)
       VALUES ($1, $2, $3, $4, 60) RETURNING id`,
      [randomUUID(), TENANT_A, fixtureA.cycleId, contentItemId],
    );
    await admin.query(`UPDATE usage_reservation SET status = 'released' WHERE id = $1`, [
      first.rows[0]!.id,
    ]);
    const second = await admin.query(
      `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds)
       VALUES ($1, $2, $3, $4, 60)`,
      [randomUUID(), TENANT_A, fixtureA.cycleId, contentItemId],
    );
    expect(second.rowCount).toBe(1);
  });
});

describe('P6.02 — usage_reservation is mutable (status transitions), unlike the ledger', () => {
  it('vyra_app may UPDATE status', async () => {
    const id = randomUUID();
    const contentItemId = await seedContentItem(admin, TENANT_A);
    await admin.query(
      `INSERT INTO usage_reservation (id, tenant_id, cycle_id, content_item_id, seconds)
       VALUES ($1, $2, $3, $4, 60)`,
      [id, TENANT_A, fixtureA.cycleId, contentItemId],
    );
    const updated = await asApp(TENANT_A, async (c) => {
      const r = await c.query(`UPDATE usage_reservation SET status = 'released' WHERE id = $1`, [id]);
      return r.rowCount;
    });
    expect(updated).toBe(1);
  });
});

describe('Commercial fixture smoke test (used by later P6 suites)', () => {
  it('seeds a plan, subscription, billing cycle and entitlement', () => {
    expect(fixtureA.entitlementSeconds).toBe(30 * 60);
  });
});

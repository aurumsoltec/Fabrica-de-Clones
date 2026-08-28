import { Client } from 'pg';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/migrate';
import { checkFf01 } from '../src/fitness/ff-01';
import { createDatabase, type VyraDatabase } from '../src/pool';
import { withTenant } from '../src/tenant-context';
import {
  computeContribution,
  createSubscription,
  deriveEntitlement,
  getActiveBillingCycle,
  getEntitlement,
  getPlanByCode,
  getSubscription,
  isSubscriptionActiveState,
  listPlans,
  openBillingCycle,
  recordPaymentStatus,
  setContractedRevenue,
} from '../src/subscription/operations';
import {
  PLATFORM_PROVIDERS,
  getProviderSnapshot,
  listProviderSnapshots,
  refreshProviderSnapshots,
} from '../src/provider-health/operations';
import { getUsageBalance } from '../src/usage/balance';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
} from './support/ephemeral-postgres';

/**
 * P6.05 — Plan catalogue and entitlement derivation.
 * P6.06 — Subscription, billing cycle and manual payment status.
 */

const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');
const pg = startEphemeralPostgres();

const TENANT_A = '11111111-1111-1111-1111-111111111111';
const USER_ADMIN = '33333333-3333-3333-3333-333333333333';

let adminUrl: string;
let dbName: string;
let dbUrl: string;
let admin: Client;
let appDb: VyraDatabase;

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

  await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1,'A','cm-a')`, [TENANT_A]);
  // P3.06's user_internal_role_matches_type constraint requires internal_role
  // set for every type='internal' row.
  await admin.query(
    `INSERT INTO "user" (id, email, password_hash, type, internal_role) VALUES ($1,'admin@example.test','argon2id$dummy','internal','ADMIN')`,
    [USER_ADMIN],
  );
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

describe('P6.05 AC-1 — the plan catalogue represents the four MVP plans', () => {
  it('essential=15, growth=30, scale=60, enterprise=custom (NULL)', async () => {
    const plans = await listPlans(admin as never);
    const byCode = new Map(plans.map((p) => [p.code, p]));
    expect(byCode.get('essential')?.minutesPerCycle).toBe(15);
    expect(byCode.get('growth')?.minutesPerCycle).toBe(30);
    expect(byCode.get('scale')?.minutesPerCycle).toBe(60);
    expect(byCode.get('enterprise')?.minutesPerCycle).toBeNull();
  });

  it('plan is platform-owned: no tenant_id, no RLS', async () => {
    const cols = await admin.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name='plan' AND column_name='tenant_id'`,
    );
    expect(cols.rowCount).toBe(0);
    const rls = await admin.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE relname='plan'`,
    );
    expect(rls.rows[0]!.relrowsecurity).toBe(false);
  });

  it('minimum_billable_seconds is per-plan configuration, not a constant (FR-UC08)', async () => {
    const plan = await getPlanByCode(admin as never, 'growth');
    expect(plan!.minimumBillableSeconds).toBe(60);
    // Proof it is configuration: it can differ per plan row without a schema change.
    await admin.query(`UPDATE plan SET minimum_billable_seconds = 45 WHERE code = 'growth'`);
    const updated = await getPlanByCode(admin as never, 'growth');
    expect(updated!.minimumBillableSeconds).toBe(45);
    await admin.query(`UPDATE plan SET minimum_billable_seconds = 60 WHERE code = 'growth'`); // restore
  });
});

describe('P6.05 AC-2 / AC-3 — entitlement is derived, never hand-edited, and drives the balance', () => {
  it('deriveEntitlement computes seconds from the plan and is the only writer', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const result = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      const cycle = await openBillingCycle(tx, {
        subscriptionId: subscription.id,
        cycleStart: new Date('2026-03-01T00:00:00Z'),
        cycleEnd: new Date('2026-04-01T00:00:00Z'),
      });
      const entitlement = await deriveEntitlement(tx, subscription.id, cycle.id);
      return { subscription, cycle, entitlement };
    });
    expect(result.entitlement.entitlementSeconds).toBe(30 * 60);
    expect(result.entitlement.source).toContain('growth');
  });

  it('entitlement has no UPDATE/DELETE grant for vyra_app (AC-2)', async () => {
    const rows = await admin.query<{ u: boolean; d: boolean }>(
      `SELECT has_table_privilege('vyra_app','entitlement','UPDATE') AS u,
              has_table_privilege('vyra_app','entitlement','DELETE') AS d`,
    );
    expect(rows.rows[0]!.u).toBe(false);
    expect(rows.rows[0]!.d).toBe(false);
  });

  it('EX-P6-05a — no writable entitlement-update path exists in the operations module', async () => {
    const operations = await import('../src/subscription/operations');
    const exportNames = Object.keys(operations);
    expect(exportNames).not.toContain('updateEntitlement');
    expect(exportNames).not.toContain('setEntitlement');
  });

  it('AC-3 — remaining capacity is the ledger fold, never a stored authoritative column', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const { subscriptionId, cycleId } = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      const cycle = await openBillingCycle(tx, {
        subscriptionId: subscription.id,
        cycleStart: new Date('2026-05-01T00:00:00Z'),
        cycleEnd: new Date('2026-06-01T00:00:00Z'),
      });
      await deriveEntitlement(tx, subscription.id, cycle.id);
      return { subscriptionId: subscription.id, cycleId: cycle.id };
    });

    const balance = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => getUsageBalance(tx, cycleId));
    expect(balance).not.toBeNull();
    expect(balance!.remainingSeconds).toBe(30 * 60);
    expect(balance!.entitlementSeconds).toBe(30 * 60);

    // There is no "entitlement.remaining_seconds" column at all (FF-07/FR-UC05).
    const cols = await admin.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name='entitlement'`,
    );
    const names = cols.rows.map((r) => r.column_name);
    expect(names).not.toContain('remaining_seconds');
    expect(names).not.toContain('remaining_minutes');

    void subscriptionId;
  });

  it('deriveEntitlement is idempotent: calling it twice for the same cycle yields one row', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      const cycle = await openBillingCycle(tx, {
        subscriptionId: subscription.id,
        cycleStart: new Date('2026-07-01T00:00:00Z'),
        cycleEnd: new Date('2026-08-01T00:00:00Z'),
      });
      const first = await deriveEntitlement(tx, subscription.id, cycle.id);
      const second = await deriveEntitlement(tx, subscription.id, cycle.id);
      expect(second.id).toBe(first.id);

      const count = await tx.client.query<{ c: string }>(
        `SELECT count(*)::text AS c FROM entitlement WHERE cycle_id = $1`,
        [cycle.id],
      );
      expect(Number(count.rows[0]!.c)).toBe(1);
    });
  });
});

describe('P6.05 AC-4 — plan changes take effect at the cycle boundary, not mid-period', () => {
  it('deriving entitlement for the CURRENT cycle again does not change its value after a plan swap', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const scale = await getPlanByCode(admin as never, 'scale');

    const { subscriptionId, cycleId, initialSeconds } = await withTenant(
      appDb, { tenantId: TENANT_A }, async (tx) => {
        const subscription = await createSubscription(tx, { planId: growth!.id });
        const cycle = await openBillingCycle(tx, {
          subscriptionId: subscription.id,
          cycleStart: new Date('2026-09-01T00:00:00Z'),
          cycleEnd: new Date('2026-10-01T00:00:00Z'),
        });
        const entitlement = await deriveEntitlement(tx, subscription.id, cycle.id);
        return { subscriptionId: subscription.id, cycleId: cycle.id, initialSeconds: entitlement.entitlementSeconds };
      },
    );
    expect(initialSeconds).toBe(30 * 60);

    // Mid-period plan swap on the subscription record...
    await admin.query('UPDATE subscription SET plan_id = $1 WHERE id = $2', [scale!.id, subscriptionId]);

    // ...but re-deriving for the SAME (already-entitled) cycle observes the
    // existing row rather than recomputing it (unique on (tenant_id, cycle_id)).
    const stillSame = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      deriveEntitlement(tx, subscriptionId, cycleId),
    );
    expect(stillSame.entitlementSeconds).toBe(initialSeconds);

    // A NEW cycle (the next boundary) picks up the new plan.
    const nextCycleSeconds = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const nextCycle = await openBillingCycle(tx, {
        subscriptionId,
        cycleStart: new Date('2026-10-01T00:00:00Z'),
        cycleEnd: new Date('2026-11-01T00:00:00Z'),
      });
      const entitlement = await deriveEntitlement(tx, subscriptionId, nextCycle.id);
      return entitlement.entitlementSeconds;
    });
    expect(nextCycleSeconds).toBe(60 * 60);
  });
});

describe('P6.06 AC-1 — subscription carries plan, billing cycle boundaries and payment status', () => {
  it('exposes the canonical columns', async () => {
    const cols = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name='subscription'`,
    );
    const names = cols.rows.map((r) => r.column_name);
    for (const expected of ['plan_id', 'status', 'payment_status', 'external_payment_ref', 'notes']) {
      expect(names).toContain(expected);
    }
    const cycleCols = await admin.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name='billing_cycle'`,
    );
    const cycleNames = cycleCols.rows.map((r) => r.column_name);
    expect(cycleNames).toEqual(
      expect.arrayContaining(['cycle_start', 'cycle_end', 'status', 'subscription_id']),
    );
  });

  it('payment_status is the FR-BL03 four-value enum', async () => {
    const rows = await admin.query<{ enumlabel: string }>(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
       WHERE t.typname='payment_status' ORDER BY e.enumsortorder`,
    );
    expect(rows.rows.map((r) => r.enumlabel)).toEqual(['pending', 'paid', 'overdue', 'suspended']);
  });
});

describe('P6.06 AC-2 — payment status is recorded by an administrator and audited', () => {
  it('recordPaymentStatus updates the row and writes an audit_record in the same transaction', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const subscriptionId = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      await recordPaymentStatus(tx, {
        subscriptionId: subscription.id,
        newStatus: 'paid',
        actorUserId: USER_ADMIN,
      });
      return subscription.id;
    });

    const sub = await admin.query<{ payment_status: string }>(
      'SELECT payment_status FROM subscription WHERE id = $1',
      [subscriptionId],
    );
    expect(sub.rows[0]!.payment_status).toBe('paid');

    const audit = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM audit_record
        WHERE subject_type = 'subscription' AND subject_id = $1
          AND action = 'subscription.payment_status_changed'`,
      [subscriptionId],
    );
    expect(Number(audit.rows[0]!.c)).toBe(1);
  });
});

describe('P6.06 AC-3 / EX-P6-06a — suspension makes the T01 precondition fail', () => {
  it('isSubscriptionActiveState is false when payment_status = suspended', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const subscriptionId = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      await recordPaymentStatus(tx, {
        subscriptionId: subscription.id,
        newStatus: 'suspended',
        actorUserId: USER_ADMIN,
      });
      return subscription.id;
    });

    const subscription = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getSubscription(tx, subscriptionId),
    );
    expect(isSubscriptionActiveState(subscription!)).toBe(false);
  });

  it('isSubscriptionActiveState is true for an active, non-suspended subscription', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const subscriptionId = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      await recordPaymentStatus(tx, {
        subscriptionId: subscription.id,
        newStatus: 'paid',
        actorUserId: USER_ADMIN,
      });
      return subscription.id;
    });
    const subscription = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getSubscription(tx, subscriptionId),
    );
    expect(isSubscriptionActiveState(subscription!)).toBe(true);
  });
});

describe('P6.06 AC-4 — no code path contacts a payment provider', () => {
  it('the subscription operations module imports nothing network-shaped', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(
      join(__dirname, '..', 'src', 'subscription', 'operations.ts'),
      'utf8',
    );
    for (const forbidden of ['stripe', 'asaas', 'mercadopago', 'pagarme', 'fetch(', 'axios', 'https.request']) {
      expect(source.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });
});

describe('FF-01 stays green with the full P6 schema in place', () => {
  it('reports no violation', async () => {
    const violations = await checkFf01(admin as never);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('getActiveBillingCycle / getEntitlement read helpers', () => {
  it('return the seeded rows', async () => {
    const growth = await getPlanByCode(admin as never, 'growth');
    const { subscriptionId, cycleId } = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      const cycle = await openBillingCycle(tx, {
        subscriptionId: subscription.id,
        cycleStart: new Date('2027-01-01T00:00:00Z'),
        cycleEnd: new Date('2027-02-01T00:00:00Z'),
      });
      await deriveEntitlement(tx, subscription.id, cycle.id);
      return { subscriptionId: subscription.id, cycleId: cycle.id };
    });

    const active = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getActiveBillingCycle(tx, subscriptionId),
    );
    expect(active?.id).toBe(cycleId);

    const entitlement = await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      getEntitlement(tx, cycleId),
    );
    expect(entitlement?.entitlementSeconds).toBe(30 * 60);
  });
});

describe('P15.17 AC-4 / ADR-0036 — setContractedRevenue and computeContribution', () => {
  async function openCycle(cycleStart: Date, cycleEnd: Date) {
    const growth = await getPlanByCode(admin as never, 'growth');
    return withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, { planId: growth!.id });
      const cycle = await openBillingCycle(tx, { subscriptionId: subscription.id, cycleStart, cycleEnd });
      return cycle.id;
    });
  }

  async function insertCost(opts: {
    tenantId: string;
    provider: string;
    amountMicros: bigint | null;
    currency: string;
    source: 'provider_api' | 'estimated' | 'manual';
    recordedAt: Date;
    costUnavailableReason?: string;
  }) {
    await admin.query(
      `INSERT INTO provider_cost_entry
         (id, tenant_id, provider, cost_type, provider_ref, amount_micros, currency, source, cost_unavailable_reason, recorded_at)
       VALUES (gen_random_uuid(), $1, $2, 'video_render', gen_random_uuid()::text, $3, $4, $5, $6, $7)`,
      [
        opts.tenantId, opts.provider, opts.amountMicros?.toString() ?? null, opts.currency,
        opts.source, opts.costUnavailableReason ?? null, opts.recordedAt,
      ],
    );
  }

  it('no contracted revenue recorded — available: false, reason: no_revenue', async () => {
    const cycleId = await openCycle(new Date('2030-01-01T00:00:00Z'), new Date('2030-02-01T00:00:00Z'));
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => computeContribution(tx, cycleId));
    expect(result).toEqual({ available: false, cycleId, reason: 'no_revenue' });
  });

  it('revenue recorded but no cost entries in the cycle window — reason: no_cost_data', async () => {
    const cycleId = await openCycle(new Date('2030-02-01T00:00:00Z'), new Date('2030-03-01T00:00:00Z'));
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      setContractedRevenue(tx, { cycleId, amountMicros: 10_000_000n, currency: 'USD', actorUserId: USER_ADMIN }),
    );
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => computeContribution(tx, cycleId));
    expect(result).toEqual({ available: false, cycleId, reason: 'no_cost_data' });
  });

  it('revenue minus provider cost minus AWS infra — never mixing the two cost buckets', async () => {
    const cycleId = await openCycle(new Date('2030-03-01T00:00:00Z'), new Date('2030-04-01T00:00:00Z'));
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      setContractedRevenue(tx, { cycleId, amountMicros: 10_000_000n, currency: 'USD', actorUserId: USER_ADMIN }),
    );
    await insertCost({
      tenantId: TENANT_A, provider: 'heygen', amountMicros: 2_000_000n, currency: 'USD',
      source: 'provider_api', recordedAt: new Date('2030-03-15T00:00:00Z'),
    });
    await insertCost({
      tenantId: TENANT_A, provider: 'aws', amountMicros: 500_000n, currency: 'USD',
      source: 'estimated', recordedAt: new Date('2030-03-16T00:00:00Z'),
    });

    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => computeContribution(tx, cycleId));
    expect(result).toEqual({
      available: true,
      cycleId,
      currency: 'USD',
      revenueMicros: 10_000_000n,
      providerCostMicros: 2_000_000n,
      infrastructureCostMicros: 500_000n,
      contributionMicros: 7_500_000n,
      hasEstimatedCost: true,
    });
  });

  it('a cost entry outside the cycle window is never included (temporal scoping)', async () => {
    const cycleId = await openCycle(new Date('2030-04-01T00:00:00Z'), new Date('2030-05-01T00:00:00Z'));
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      setContractedRevenue(tx, { cycleId, amountMicros: 10_000_000n, currency: 'USD', actorUserId: USER_ADMIN }),
    );
    await insertCost({
      tenantId: TENANT_A, provider: 'heygen', amountMicros: 2_000_000n, currency: 'USD',
      source: 'provider_api', recordedAt: new Date('2030-03-01T00:00:00Z'), // before the window
    });
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => computeContribution(tx, cycleId));
    expect(result).toEqual({ available: false, cycleId, reason: 'no_cost_data' });
  });

  it('a cost entry with an unavailable amount makes the total incomplete, never silently dropped (GATE-COST01)', async () => {
    const cycleId = await openCycle(new Date('2030-05-01T00:00:00Z'), new Date('2030-06-01T00:00:00Z'));
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      setContractedRevenue(tx, { cycleId, amountMicros: 10_000_000n, currency: 'USD', actorUserId: USER_ADMIN }),
    );
    await insertCost({
      tenantId: TENANT_A, provider: 'heygen', amountMicros: null, currency: 'USD',
      source: 'estimated', recordedAt: new Date('2030-05-15T00:00:00Z'), costUnavailableReason: 'no_usage_field',
    });
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => computeContribution(tx, cycleId));
    expect(result).toEqual({ available: false, cycleId, reason: 'no_cost_data' });
  });

  it('a cost entry in a different currency than revenue never gets subtracted implicitly', async () => {
    const cycleId = await openCycle(new Date('2030-06-01T00:00:00Z'), new Date('2030-07-01T00:00:00Z'));
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      setContractedRevenue(tx, { cycleId, amountMicros: 10_000_000n, currency: 'USD', actorUserId: USER_ADMIN }),
    );
    await insertCost({
      tenantId: TENANT_A, provider: 'heygen', amountMicros: 2_000_000n, currency: 'EUR',
      source: 'provider_api', recordedAt: new Date('2030-06-15T00:00:00Z'),
    });
    const result = await withTenant(appDb, { tenantId: TENANT_A }, (tx) => computeContribution(tx, cycleId));
    expect(result).toEqual({ available: false, cycleId, reason: 'currency_mismatch' });
  });

  it('setContractedRevenue writes an audit_record in the same transaction', async () => {
    const cycleId = await openCycle(new Date('2030-07-01T00:00:00Z'), new Date('2030-08-01T00:00:00Z'));
    await withTenant(appDb, { tenantId: TENANT_A }, (tx) =>
      setContractedRevenue(tx, { cycleId, amountMicros: 5_000_000n, currency: 'BRL', actorUserId: USER_ADMIN }),
    );
    const audit = await admin.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM audit_record
        WHERE subject_type = 'billing_cycle' AND subject_id = $1
          AND action = 'billing_cycle.contracted_revenue_set'`,
      [cycleId],
    );
    expect(Number(audit.rows[0]!.c)).toBe(1);
  });

  it('the database rejects an amount with no currency, or a currency with no amount (paired CHECK)', async () => {
    const cycleId = await openCycle(new Date('2030-08-01T00:00:00Z'), new Date('2030-09-01T00:00:00Z'));
    await expect(
      admin.query('UPDATE billing_cycle SET contracted_revenue_micros = 1000 WHERE id = $1', [cycleId]),
    ).rejects.toThrow(/billing_cycle_contracted_revenue_paired/);
  });
});

describe('P15.18 / ADR-0036 — provider_operational_snapshot', () => {
  it('refreshProviderSnapshots writes one row per platform provider, status derived from PROVIDER_MODE, balance always null+reason', async () => {
    const rows = await refreshProviderSnapshots(admin as never, 'mock');
    expect(rows.map((r) => r.provider).sort()).toEqual([...PLATFORM_PROVIDERS].sort());
    for (const row of rows) {
      expect(row.providerMode).toBe('mock');
      expect(row.status).toBe('mock');
      expect(row.balanceMicros).toBeNull();
      expect(row.balanceCurrency).toBeNull();
      expect(row.balanceReason).toBe('provider_does_not_expose_balance_capability');
    }
  });

  it('a live deployment reports status "unknown", never a fabricated "healthy" (no per-vendor health-check capability exists)', async () => {
    const rows = await refreshProviderSnapshots(admin as never, 'live');
    for (const row of rows) {
      expect(row.providerMode).toBe('live');
      expect(row.status).toBe('unknown');
      expect(row.status).not.toBe('healthy');
    }
    await refreshProviderSnapshots(admin as never, 'mock'); // restore for subsequent tests
  });

  it('is idempotent: refreshing twice upserts, never duplicates a provider row', async () => {
    await refreshProviderSnapshots(admin as never, 'mock');
    await refreshProviderSnapshots(admin as never, 'mock');
    const rows = await listProviderSnapshots(admin as never);
    const providers = rows.map((r) => r.provider);
    expect(new Set(providers).size).toBe(providers.length);
  });

  it('getProviderSnapshot reads a single provider row', async () => {
    await refreshProviderSnapshots(admin as never, 'mock');
    const row = await getProviderSnapshot(admin as never, 'heygen');
    expect(row?.provider).toBe('heygen');
  });

  it('the table carries no tenant_id and no RLS — platform-owned (database-schema.md §2)', async () => {
    const cols = await admin.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name='provider_operational_snapshot' AND column_name='tenant_id'`,
    );
    expect(cols.rowCount).toBe(0);
    const rls = await admin.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE relname='provider_operational_snapshot'`,
    );
    expect(rls.rows[0]!.relrowsecurity).toBe(false);
  });

  it('the database rejects a balance amount with no currency, or an amount with no reason (paired CHECKs)', async () => {
    await refreshProviderSnapshots(admin as never, 'mock');
    await expect(
      admin.query(
        `UPDATE provider_operational_snapshot SET balance_micros = 1000, balance_reason = NULL WHERE provider = 'heygen'`,
      ),
    ).rejects.toThrow(/provider_operational_snapshot_null_balance_has_reason|provider_operational_snapshot_balance_has_currency/);
    await refreshProviderSnapshots(admin as never, 'mock'); // restore
  });
});

describe('Enterprise custom capacity (OQ-P6-01)', () => {
  it('deriveEntitlement uses the subscription override when the plan has no fixed minutes', async () => {
    const enterprise = await getPlanByCode(admin as never, 'enterprise');
    const entitlementSeconds = await withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
      const subscription = await createSubscription(tx, {
        planId: enterprise!.id,
        customMinutesPerCycle: 500,
      });
      const cycle = await openBillingCycle(tx, {
        subscriptionId: subscription.id,
        cycleStart: new Date('2028-01-01T00:00:00Z'),
        cycleEnd: new Date('2028-02-01T00:00:00Z'),
      });
      const entitlement = await deriveEntitlement(tx, subscription.id, cycle.id);
      return entitlement.entitlementSeconds;
    });
    expect(entitlementSeconds).toBe(500 * 60);
  });

  it('deriveEntitlement throws rather than fabricating a value when neither is set', async () => {
    const enterprise = await getPlanByCode(admin as never, 'enterprise');
    await expect(
      withTenant(appDb, { tenantId: TENANT_A }, async (tx) => {
        const subscription = await createSubscription(tx, { planId: enterprise!.id });
        const cycle = await openBillingCycle(tx, {
          subscriptionId: subscription.id,
          cycleStart: new Date('2029-01-01T00:00:00Z'),
          cycleEnd: new Date('2029-02-01T00:00:00Z'),
        });
        await deriveEntitlement(tx, subscription.id, cycle.id);
      }),
    ).rejects.toThrow(/OQ-P6-01|no fixed capacity/);
  });
});

import type { Client } from 'pg';
import { randomUUID } from 'node:crypto';

/**
 * Shared P6 test fixture: a plan, a subscription, an open billing cycle and
 * a derived entitlement for one tenant. Every P6 integration suite needs
 * this same shape, so it lives once rather than being re-seeded per file.
 */
export interface CommercialFixture {
  planId: string;
  subscriptionId: string;
  cycleId: string;
  entitlementSeconds: number;
}

/** Seeds against the `admin` (superuser) connection, as `vyra_migrator` would. */
export async function seedCommercialFixture(
  admin: Client,
  tenantId: string,
  planCode: 'essential' | 'growth' | 'scale' | 'enterprise' = 'growth',
): Promise<CommercialFixture> {
  const plan = await admin.query<{ id: string; minutes_per_cycle: number | null }>(
    'SELECT id, minutes_per_cycle FROM plan WHERE code = $1',
    [planCode],
  );
  const planRow = plan.rows[0];
  if (!planRow) throw new Error(`seedCommercialFixture: unknown plan code ${planCode}`);

  const subscriptionId = randomUUID();
  await admin.query(
    `INSERT INTO subscription (id, tenant_id, plan_id, status, payment_status)
     VALUES ($1, $2, $3, 'active', 'paid')`,
    [subscriptionId, tenantId, planRow.id],
  );

  const cycleId = randomUUID();
  const cycleStart = new Date('2026-01-01T00:00:00Z');
  const cycleEnd = new Date('2026-02-01T00:00:00Z');
  await admin.query(
    `INSERT INTO billing_cycle (id, tenant_id, subscription_id, cycle_start, cycle_end, status)
     VALUES ($1, $2, $3, $4, $5, 'active')`,
    [cycleId, tenantId, subscriptionId, cycleStart, cycleEnd],
  );

  const entitlementSeconds = (planRow.minutes_per_cycle ?? 15) * 60;
  await admin.query(
    `INSERT INTO entitlement (id, tenant_id, subscription_id, cycle_id, entitlement_seconds, source)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [randomUUID(), tenantId, subscriptionId, cycleId, entitlementSeconds, `plan:${planCode}`],
  );

  return { planId: planRow.id, subscriptionId, cycleId, entitlementSeconds };
}

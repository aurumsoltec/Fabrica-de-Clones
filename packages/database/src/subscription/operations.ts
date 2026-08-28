import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { TenantTransaction } from '../tenant-context';
import type { BillingCycleStatus, PaymentStatus, SubscriptionStatus } from '../schema/commercial';

/**
 * Plan catalogue, subscription, billing cycle and entitlement derivation —
 * module 16 `plans` and module 17 `subscription` (`architecture.md` §4),
 * P6.05 and P6.06.
 *
 * `deriveEntitlement` is the **only** way an `entitlement` row comes to
 * exist — there is no `updateEntitlement`, and the table has no UPDATE/
 * DELETE grant (P6.05 AC-2: "no directly writable entitlement field").
 */

// ── plan catalogue (read-only; platform-owned, no RLS) ──────────────────

export interface PlanRow {
  id: string;
  code: string;
  name: string;
  minutesPerCycle: number | null;
  minimumBillableSeconds: number;
  features: Record<string, unknown>;
}

interface PlanRowDb {
  id: string;
  code: string;
  name: string;
  minutes_per_cycle: number | null;
  minimum_billable_seconds: number;
  features: Record<string, unknown>;
}

const mapPlan = (r: PlanRowDb): PlanRow => ({
  id: r.id,
  code: r.code,
  name: r.name,
  minutesPerCycle: r.minutes_per_cycle,
  minimumBillableSeconds: r.minimum_billable_seconds,
  features: r.features,
});

/** `plan` is platform-owned (no RLS) — any pool client may read it. */
export async function listPlans(client: PoolClient): Promise<PlanRow[]> {
  const result = await client.query<PlanRowDb>('SELECT * FROM plan ORDER BY code');
  return result.rows.map(mapPlan);
}

export async function getPlanByCode(client: PoolClient, code: string): Promise<PlanRow | null> {
  const result = await client.query<PlanRowDb>('SELECT * FROM plan WHERE code = $1', [code]);
  return result.rows[0] ? mapPlan(result.rows[0]) : null;
}

/**
 * `usage-ledger.md` §4 — `minimumBillableSeconds` "defaults to 60 and is
 * configuration per plan, not a constant." T08/T11 (P11.08) resolve it
 * through here rather than a literal at the call site.
 */
export async function getPlanById(client: PoolClient, id: string): Promise<PlanRow | null> {
  const result = await client.query<PlanRowDb>('SELECT * FROM plan WHERE id = $1', [id]);
  return result.rows[0] ? mapPlan(result.rows[0]) : null;
}

// ── subscription ─────────────────────────────────────────────────────────

export interface SubscriptionRow {
  id: string;
  tenantId: string;
  planId: string;
  status: SubscriptionStatus;
  paymentStatus: PaymentStatus;
  customMinutesPerCycle: number | null;
  externalPaymentRef: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SubscriptionRowDb {
  id: string;
  tenant_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  payment_status: PaymentStatus;
  custom_minutes_per_cycle: number | null;
  external_payment_ref: string | null;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

const mapSubscription = (r: SubscriptionRowDb): SubscriptionRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  planId: r.plan_id,
  status: r.status,
  paymentStatus: r.payment_status,
  customMinutesPerCycle: r.custom_minutes_per_cycle,
  externalPaymentRef: r.external_payment_ref,
  notes: r.notes,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface CreateSubscriptionInput {
  planId: string;
  /** Enterprise custom capacity (OQ-P6-01); ignored for fixed plans. */
  customMinutesPerCycle?: number;
  externalPaymentRef?: string;
  notes?: string;
}

export async function createSubscription(
  tx: TenantTransaction,
  input: CreateSubscriptionInput,
): Promise<SubscriptionRow> {
  const result = await tx.client.query<SubscriptionRowDb>(
    `INSERT INTO subscription (id, tenant_id, plan_id, custom_minutes_per_cycle, external_payment_ref, notes)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      randomUUID(), tx.tenantId, input.planId,
      input.customMinutesPerCycle ?? null, input.externalPaymentRef ?? null, input.notes ?? null,
    ],
  );
  return mapSubscription(result.rows[0]!);
}

/** FR-BL01..FR-BL04 — no gateway; payment status is set by an administrator only. */
export interface RecordPaymentStatusInput {
  subscriptionId: string;
  newStatus: PaymentStatus;
  actorUserId: string;
  correlationId?: string;
}

/**
 * AC-2 (P6.06) — recorded by an administrator and audited. The audit write
 * happens in the same transaction as the status change, so the two can never
 * disagree about whether the change happened.
 */
export async function recordPaymentStatus(
  tx: TenantTransaction,
  input: RecordPaymentStatusInput,
): Promise<SubscriptionRow> {
  const before = await tx.client.query<SubscriptionRowDb>(
    'SELECT * FROM subscription WHERE id = $1 AND tenant_id = $2',
    [input.subscriptionId, tx.tenantId],
  );
  const beforeRow = before.rows[0];
  if (!beforeRow) throw new Error(`recordPaymentStatus: subscription ${input.subscriptionId} not found`);

  const updated = await tx.client.query<SubscriptionRowDb>(
    `UPDATE subscription SET payment_status = $1, updated_at = now()
      WHERE id = $2 AND tenant_id = $3
      RETURNING *`,
    [input.newStatus, input.subscriptionId, tx.tenantId],
  );
  const afterRow = updated.rows[0]!;

  await tx.client.query(
    `INSERT INTO audit_record
       (id, tenant_id, actor_user_id, actor_type, action, subject_type, subject_id,
        correlation_id, metadata, retain_until)
     VALUES ($1, $2, $3, 'internal', 'subscription.payment_status_changed', 'subscription', $4,
             $5, $6, now() + interval '5 years')`,
    [
      randomUUID(), tx.tenantId, input.actorUserId, input.subscriptionId,
      input.correlationId ?? null,
      JSON.stringify({ before: beforeRow.payment_status, after: afterRow.payment_status }),
    ],
  );

  return mapSubscription(afterRow);
}

/**
 * AC-3 (P6.06) / AC-4 (P6.05) — the derived guard predicate a future T01
 * precondition (wired in P8) reads. Suspension — subscription-level or
 * payment-status-level — makes this false.
 */
export function isSubscriptionActiveState(subscription: {
  status: SubscriptionStatus;
  paymentStatus: PaymentStatus;
}): boolean {
  return subscription.status === 'active' && subscription.paymentStatus !== 'suspended';
}

export async function getSubscription(
  tx: TenantTransaction,
  subscriptionId: string,
): Promise<SubscriptionRow | null> {
  const result = await tx.client.query<SubscriptionRowDb>(
    'SELECT * FROM subscription WHERE id = $1 AND tenant_id = $2',
    [subscriptionId, tx.tenantId],
  );
  return result.rows[0] ? mapSubscription(result.rows[0]) : null;
}

/**
 * P15.04/P15.11/P15.17 — "the" subscription a tenant's own dashboard or an
 * administrator's per-tenant view reads. The schema places no uniqueness
 * constraint on `(tenant_id)` (a historical subscription is never deleted,
 * only superseded), so "current" is the most recently created row — the one
 * `createSubscription` would have most recently inserted.
 */
export async function getCurrentSubscriptionForTenant(tx: TenantTransaction): Promise<SubscriptionRow | null> {
  const result = await tx.client.query<SubscriptionRowDb>(
    'SELECT * FROM subscription WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
    [tx.tenantId],
  );
  return result.rows[0] ? mapSubscription(result.rows[0]) : null;
}

// ── billing cycle ────────────────────────────────────────────────────────

export interface BillingCycleRow {
  id: string;
  tenantId: string;
  subscriptionId: string;
  cycleStart: Date;
  cycleEnd: Date;
  status: BillingCycleStatus;
  createdAt: Date;
}

interface BillingCycleRowDb {
  id: string;
  tenant_id: string;
  subscription_id: string;
  cycle_start: Date;
  cycle_end: Date;
  status: BillingCycleStatus;
  created_at: Date;
}

const mapBillingCycle = (r: BillingCycleRowDb): BillingCycleRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  subscriptionId: r.subscription_id,
  cycleStart: r.cycle_start,
  cycleEnd: r.cycle_end,
  status: r.status,
  createdAt: r.created_at,
});

export interface OpenBillingCycleInput {
  subscriptionId: string;
  cycleStart: Date;
  cycleEnd: Date;
}

/**
 * Idempotent on `(subscription_id, cycle_start)` (the migration's unique
 * constraint) — opening the same cycle twice observes the existing row
 * rather than erroring or duplicating.
 */
export async function openBillingCycle(
  tx: TenantTransaction,
  input: OpenBillingCycleInput,
): Promise<BillingCycleRow> {
  const insert = await tx.client.query<BillingCycleRowDb>(
    `INSERT INTO billing_cycle (id, tenant_id, subscription_id, cycle_start, cycle_end)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (subscription_id, cycle_start) DO NOTHING
     RETURNING *`,
    [randomUUID(), tx.tenantId, input.subscriptionId, input.cycleStart, input.cycleEnd],
  );
  if (insert.rowCount === 1) return mapBillingCycle(insert.rows[0]!);

  const existing = await tx.client.query<BillingCycleRowDb>(
    'SELECT * FROM billing_cycle WHERE subscription_id = $1 AND cycle_start = $2',
    [input.subscriptionId, input.cycleStart],
  );
  const row = existing.rows[0];
  if (!row) throw new Error('openBillingCycle: conflict observed but no matching row found');
  return mapBillingCycle(row);
}

export async function getActiveBillingCycle(
  tx: TenantTransaction,
  subscriptionId: string,
): Promise<BillingCycleRow | null> {
  const result = await tx.client.query<BillingCycleRowDb>(
    `SELECT * FROM billing_cycle
      WHERE tenant_id = $1 AND subscription_id = $2 AND status = 'active'
      ORDER BY cycle_start DESC LIMIT 1`,
    [tx.tenantId, subscriptionId],
  );
  return result.rows[0] ? mapBillingCycle(result.rows[0]) : null;
}

// ── entitlement derivation ───────────────────────────────────────────────

export interface EntitlementRow {
  id: string;
  tenantId: string;
  subscriptionId: string;
  cycleId: string;
  entitlementSeconds: number;
  source: string;
  createdAt: Date;
}

interface EntitlementRowDb {
  id: string;
  tenant_id: string;
  subscription_id: string;
  cycle_id: string;
  entitlement_seconds: number;
  source: string;
  created_at: Date;
}

const mapEntitlement = (r: EntitlementRowDb): EntitlementRow => ({
  id: r.id,
  tenantId: r.tenant_id,
  subscriptionId: r.subscription_id,
  cycleId: r.cycle_id,
  entitlementSeconds: r.entitlement_seconds,
  source: r.source,
  createdAt: r.created_at,
});

/**
 * The only writer of `entitlement` (P6.05 AC-2). Reads `plan` (joined
 * through `subscription`) and `subscription.custom_minutes_per_cycle`,
 * computes seconds, and INSERTs — idempotently, via the `(tenant_id,
 * cycle_id)` unique constraint. AC-4 — called once per cycle (at the cycle
 * boundary), never mid-period for an existing cycle's row.
 */
export async function deriveEntitlement(
  tx: TenantTransaction,
  subscriptionId: string,
  cycleId: string,
  source = 'plan',
): Promise<EntitlementRow> {
  const context = await tx.client.query<{
    plan_code: string;
    minutes_per_cycle: number | null;
    custom_minutes_per_cycle: number | null;
  }>(
    `SELECT p.code AS plan_code, p.minutes_per_cycle, s.custom_minutes_per_cycle
       FROM subscription s JOIN plan p ON p.id = s.plan_id
      WHERE s.id = $1 AND s.tenant_id = $2`,
    [subscriptionId, tx.tenantId],
  );
  const row = context.rows[0];
  if (!row) throw new Error(`deriveEntitlement: subscription ${subscriptionId} not found`);

  const minutes = row.custom_minutes_per_cycle ?? row.minutes_per_cycle;
  if (minutes === null) {
    throw new Error(
      `deriveEntitlement: plan ${row.plan_code} has no fixed capacity and the subscription ` +
        `carries no custom_minutes_per_cycle override (OQ-P6-01)`,
    );
  }
  const entitlementSeconds = minutes * 60;

  const insert = await tx.client.query<EntitlementRowDb>(
    `INSERT INTO entitlement (id, tenant_id, subscription_id, cycle_id, entitlement_seconds, source)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (tenant_id, cycle_id) DO NOTHING
     RETURNING *`,
    [randomUUID(), tx.tenantId, subscriptionId, cycleId, entitlementSeconds, `${source}:${row.plan_code}`],
  );
  if (insert.rowCount === 1) return mapEntitlement(insert.rows[0]!);

  const existing = await tx.client.query<EntitlementRowDb>(
    'SELECT * FROM entitlement WHERE tenant_id = $1 AND cycle_id = $2',
    [tx.tenantId, cycleId],
  );
  const existingRow = existing.rows[0];
  if (!existingRow) throw new Error('deriveEntitlement: conflict observed but no matching row found');
  return mapEntitlement(existingRow);
}

export async function getEntitlement(
  tx: TenantTransaction,
  cycleId: string,
): Promise<EntitlementRow | null> {
  const result = await tx.client.query<EntitlementRowDb>(
    'SELECT * FROM entitlement WHERE tenant_id = $1 AND cycle_id = $2',
    [tx.tenantId, cycleId],
  );
  return result.rows[0] ? mapEntitlement(result.rows[0]) : null;
}

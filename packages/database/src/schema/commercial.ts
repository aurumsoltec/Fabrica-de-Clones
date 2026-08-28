import { sql } from 'drizzle-orm';
import {
  bigint, check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';

/**
 * Commercial tables — module 16 `plans`, module 17 `subscription`
 * (`architecture.md` §4), P6.05 and P6.06.
 *
 * `plan` is platform-owned (database-schema.md §2). `subscription`,
 * `billing_cycle` and `entitlement` are client-owned. `entitlement` has no
 * UPDATE/DELETE grant (see the migration) — it is derived and appended, never
 * hand-edited (I-CM1, P6.05 AC-2).
 */

export const subscriptionStatus = pgEnum('subscription_status', ['active', 'suspended', 'cancelled']);
export const paymentStatus = pgEnum('payment_status', ['pending', 'paid', 'overdue', 'suspended']);
export const billingCycleStatus = pgEnum('billing_cycle_status', ['active', 'closed']);

/** Platform-owned (§2). FR-UC02 — Essential/Growth/Scale/Enterprise. */
export const plan = pgTable(
  'plan',
  {
    id: uuid('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    /** NULL = custom capacity (Enterprise, OQ-P6-01). */
    minutesPerCycle: integer('minutes_per_cycle'),
    /** FR-UC08 — configuration per plan, never a constant. */
    minimumBillableSeconds: integer('minimum_billable_seconds').notNull().default(60),
    features: jsonb('features').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('plan_minutes_per_cycle_positive', sql`${table.minutesPerCycle} IS NULL OR ${table.minutesPerCycle} > 0`),
    check('plan_minimum_billable_seconds_positive', sql`${table.minimumBillableSeconds} > 0`),
  ],
);

/** Client-owned. FR-BL01..FR-BL04 — no gateway; payment status is manual. */
export const subscription = pgTable(
  'subscription',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    planId: uuid('plan_id').notNull().references(() => plan.id),
    status: subscriptionStatus('status').notNull().default('active'),
    paymentStatus: paymentStatus('payment_status').notNull().default('pending'),
    /** Enterprise override (OQ-P6-01). */
    customMinutesPerCycle: integer('custom_minutes_per_cycle'),
    externalPaymentRef: text('external_payment_ref'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('subscription_tenant_idx').on(table.tenantId),
    check(
      'subscription_custom_minutes_positive',
      sql`${table.customMinutesPerCycle} IS NULL OR ${table.customMinutesPerCycle} > 0`,
    ),
  ],
);

/** Client-owned. One row per billing period; `usage_ledger_entry.cycle_id` points here. */
export const billingCycle = pgTable(
  'billing_cycle',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    subscriptionId: uuid('subscription_id').notNull().references(() => subscription.id),
    cycleStart: timestamp('cycle_start', { withTimezone: true }).notNull(),
    cycleEnd: timestamp('cycle_end', { withTimezone: true }).notNull(),
    status: billingCycleStatus('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /**
     * P15.17 / ADR-0036 — manually entered by an ADMIN, never inferred from
     * `subscription.payment_status`. NULL means "unknown", the same
     * GATE-COST01 convention `provider_cost_entry.amount_micros` uses.
     */
    contractedRevenueMicros: bigint('contracted_revenue_micros', { mode: 'bigint' }),
    contractedRevenueCurrency: text('contracted_revenue_currency'),
  },
  (table) => [
    unique('billing_cycle_subscription_id_cycle_start_key').on(table.subscriptionId, table.cycleStart),
    index('billing_cycle_tenant_idx').on(table.tenantId, table.subscriptionId),
    index('billing_cycle_tenant_active_idx').on(table.tenantId, table.status).where(sql`status = 'active'`),
    check('billing_cycle_end_after_start', sql`${table.cycleEnd} > ${table.cycleStart}`),
    check(
      'billing_cycle_contracted_revenue_currency_len',
      sql`${table.contractedRevenueCurrency} IS NULL OR char_length(${table.contractedRevenueCurrency}) = 3`,
    ),
    check(
      'billing_cycle_contracted_revenue_nonnegative',
      sql`${table.contractedRevenueMicros} IS NULL OR ${table.contractedRevenueMicros} >= 0`,
    ),
    check(
      'billing_cycle_contracted_revenue_paired',
      sql`(${table.contractedRevenueMicros} IS NULL) = (${table.contractedRevenueCurrency} IS NULL)`,
    ),
  ],
);

/**
 * Client-owned, derived, never hand-edited (P6.05 AC-2, AC-3 — never a
 * stored authoritative balance, only the entitlement a balance is computed
 * against). No UPDATE/DELETE grant exists (see the migration).
 */
export const entitlement = pgTable(
  'entitlement',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    subscriptionId: uuid('subscription_id').notNull().references(() => subscription.id),
    cycleId: uuid('cycle_id').notNull().references(() => billingCycle.id),
    entitlementSeconds: integer('entitlement_seconds').notNull(),
    /** e.g. 'plan:growth', 'plan-change', 'cycle-rollover'. */
    source: text('source').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('entitlement_tenant_id_cycle_id_key').on(table.tenantId, table.cycleId),
    index('entitlement_tenant_subscription_idx').on(table.tenantId, table.subscriptionId),
    check('entitlement_seconds_positive', sql`${table.entitlementSeconds} > 0`),
  ],
);

export type Plan = typeof plan.$inferSelect;
export type Subscription = typeof subscription.$inferSelect;
export type BillingCycle = typeof billingCycle.$inferSelect;
export type Entitlement = typeof entitlement.$inferSelect;
export type SubscriptionStatus = (typeof subscriptionStatus.enumValues)[number];
export type PaymentStatus = (typeof paymentStatus.enumValues)[number];
export type BillingCycleStatus = (typeof billingCycleStatus.enumValues)[number];

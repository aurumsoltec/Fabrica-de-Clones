import { sql } from 'drizzle-orm';
import {
  bigint, check, index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';

/**
 * `provider_cost_entry` — `provider-cost-ledger.md` (P6.04).
 *
 * Separate from `usage_ledger_entry` by construction: this file never
 * imports anything from `./usage`, and no column here is a client-usage
 * quantity. Append-only (FF-11), nullable `tenant_id` (database-schema.md
 * §2.1 — the sanctioned exception this table already occupies in
 * `src/fitness/ff-01.ts`).
 */

export const providerCostSource = pgEnum('provider_cost_source', [
  'provider_api', 'estimated', 'manual',
]);

export const providerCostEntry = pgTable(
  'provider_cost_entry',
  {
    id: uuid('id').primaryKey(),
    /** Nullable — §2.1. NULL for unallocable platform-level cost. */
    tenantId: uuid('tenant_id').references(() => tenant.id),
    provider: text('provider').notNull(),
    costType: text('cost_type').notNull(),
    providerRef: text('provider_ref').notNull(),
    /** Forward reference to generation_attempt (P8/P11, out of scope — NG3). */
    generationAttemptId: uuid('generation_attempt_id'),
    /** GATE-COST01 — nullable; never fabricated. Integer micros, never a float. */
    amountMicros: bigint('amount_micros', { mode: 'bigint' }),
    currency: text('currency').notNull(),
    source: providerCostSource('source').notNull(),
    /** Required when `amountMicros` is null (AC-3). */
    costUnavailableReason: text('cost_unavailable_reason'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The decisive constraint (ADR-0025).
    uniqueIndex('provider_cost_once').on(table.provider, table.providerRef, table.costType),
    index('provider_cost_entry_tenant_idx').on(table.tenantId),
    index('provider_cost_entry_attempt_idx').on(table.generationAttemptId),
    check('provider_cost_entry_currency_iso4217', sql`char_length(${table.currency}) = 3`),
    check(
      'provider_cost_entry_amount_non_negative',
      sql`${table.amountMicros} IS NULL OR ${table.amountMicros} >= 0`,
    ),
    check(
      'provider_cost_entry_null_cost_has_reason',
      sql`${table.amountMicros} IS NOT NULL OR ${table.costUnavailableReason} IS NOT NULL`,
    ),
  ],
);

export type ProviderCostEntry = typeof providerCostEntry.$inferSelect;
export type ProviderCostSource = (typeof providerCostSource.enumValues)[number];

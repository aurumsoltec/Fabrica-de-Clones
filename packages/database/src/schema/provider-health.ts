import { sql } from 'drizzle-orm';
import { bigint, check, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/**
 * `provider_operational_snapshot` — ADR-0036, P15.18.
 *
 * `GET /control/provider-health` and `GET /control/provider-balance`
 * (`api-contracts.md` §5) were contracted with no data source anywhere.
 * Generic, non-vendor-specific (one shape for every platform provider,
 * never a vendor-typed table): `provider`, `status`, `observedAt`, a
 * nullable `balance*` triple (GATE-COST01 convention — NULL always paired
 * with a reason), and `capabilityNote` naming what was actually checked.
 * Platform-owned (no `tenant_id`, no RLS — `src/fitness/ff-01.ts`'s
 * `PLATFORM_OWNED_TABLES`): these are platform integrations, never a
 * tenant-owned resource.
 */
export const providerOperationalSnapshot = pgTable(
  'provider_operational_snapshot',
  {
    id: uuid('id').primaryKey(),
    provider: text('provider').notNull(),
    providerMode: text('provider_mode').notNull(),
    status: text('status').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
    balanceMicros: bigint('balance_micros', { mode: 'bigint' }),
    balanceCurrency: text('balance_currency'),
    balanceReason: text('balance_reason'),
    capabilityNote: text('capability_note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('provider_operational_snapshot_provider_key').on(table.provider),
    check('provider_operational_snapshot_provider_len', sql`char_length(${table.provider}) > 0`),
    check('provider_operational_snapshot_mode', sql`${table.providerMode} IN ('mock', 'live')`),
    check(
      'provider_operational_snapshot_currency_len',
      sql`${table.balanceCurrency} IS NULL OR char_length(${table.balanceCurrency}) = 3`,
    ),
    check(
      'provider_operational_snapshot_balance_non_negative',
      sql`${table.balanceMicros} IS NULL OR ${table.balanceMicros} >= 0`,
    ),
    check(
      'provider_operational_snapshot_balance_has_currency',
      sql`${table.balanceMicros} IS NULL OR ${table.balanceCurrency} IS NOT NULL`,
    ),
    check(
      'provider_operational_snapshot_null_balance_has_reason',
      sql`${table.balanceMicros} IS NOT NULL OR ${table.balanceReason} IS NOT NULL`,
    ),
  ],
);

export type ProviderOperationalSnapshot = typeof providerOperationalSnapshot.$inferSelect;

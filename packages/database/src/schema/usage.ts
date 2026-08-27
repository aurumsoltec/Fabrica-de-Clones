import { sql } from 'drizzle-orm';
import {
  check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';

/**
 * Usage ledger tables — `usage-ledger.md` §1, §3, §5 (P6.01, P6.02).
 *
 * `usage_ledger_entry` is append-only (FF-11) and is the sole source of
 * consumption truth (ADR-0018, FR-UC05): there is no `remaining_minutes`
 * column anywhere in this schema. `usage_reservation` is the one table that
 * owns mutable `status`, so held/committed/released capacity can be tracked
 * without double-subtracting against the ledger fold (usage-ledger.md §1).
 */

export const usageEntryType = pgEnum('usage_entry_type', [
  'reserve', 'commit', 'release', 'adjustment',
]);
export const usageEntryDirection = pgEnum('usage_entry_direction', ['debit', 'credit']);
export const usageReservationStatus = pgEnum('usage_reservation_status', [
  'held', 'committed', 'released',
]);

/**
 * Append-only (FF-11). `tenant_id` + `generation_attempt_id` is the unique
 * key that makes a duplicate commit structurally impossible (ADR-0018).
 */
export const usageLedgerEntry = pgTable(
  'usage_ledger_entry',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    /** Forward reference to billing_cycle (P6.06); no Drizzle FK declared. */
    cycleId: uuid('cycle_id').notNull(),
    entryType: usageEntryType('entry_type').notNull(),
    /** Always a positive magnitude (usage-ledger.md §3); direction carries sign. */
    seconds: integer('seconds').notNull(),
    direction: usageEntryDirection('direction').notNull(),
    /** Forward reference to generation_attempt (P8/P11, out of scope — NG3). */
    generationAttemptId: uuid('generation_attempt_id'),
    reservationId: uuid('reservation_id').references((): AnyPgColumn => usageReservation.id),
    /** Adjustment idempotency key (usage-ledger.md §5). */
    idempotencyKey: text('idempotency_key'),
    reasonCode: text('reason_code').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    // Partial unique index — mirrors the migration's `usage_commit_once`
    // (`WHERE entry_type = 'commit'`). This is the decisive constraint that
    // makes a duplicate commit for the same attempt structurally impossible.
    uniqueIndex('usage_commit_once')
      .on(table.tenantId, table.generationAttemptId)
      .where(sql`entry_type = 'commit'`),
    uniqueIndex('usage_adjustment_idempotency_once')
      .on(table.tenantId, table.idempotencyKey)
      .where(sql`entry_type = 'adjustment' AND idempotency_key IS NOT NULL`),
    index('usage_ledger_entry_tenant_cycle_idx').on(table.tenantId, table.cycleId),
    index('usage_ledger_entry_attempt_idx').on(table.tenantId, table.generationAttemptId),
    index('usage_ledger_entry_reservation_idx').on(table.tenantId, table.reservationId),
    check('usage_ledger_entry_seconds_positive', sql`${table.seconds} > 0`),
    check(
      'usage_ledger_entry_idempotency_key_shape',
      sql`${table.idempotencyKey} IS NULL OR ${table.idempotencyKey} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

/**
 * Mutable — the one table that owns `status` (usage-ledger.md §1). The
 * partial unique index on `(tenant_id, content_item_id) WHERE status='held'`
 * is what makes double reservation structurally impossible (P6.02 AC-1).
 */
export const usageReservation = pgTable(
  'usage_reservation',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    /** Forward reference to billing_cycle (P6.06); no Drizzle FK declared. */
    cycleId: uuid('cycle_id').notNull(),
    /** Forward reference to content_item (P8, out of scope — NG3). */
    contentItemId: uuid('content_item_id').notNull(),
    seconds: integer('seconds').notNull(),
    status: usageReservationStatus('status').notNull().default('held'),
    /** T08 sha256(scriptVersionId+voiceCloneId+params) representability (AC-3). */
    idempotencyKey: text('idempotency_key'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('usage_reservation_live')
      .on(table.tenantId, table.contentItemId)
      .where(sql`status = 'held'`),
    index('usage_reservation_tenant_cycle_idx').on(table.tenantId, table.cycleId),
    index('usage_reservation_status_idx').on(table.tenantId, table.status),
    check('usage_reservation_seconds_positive', sql`${table.seconds} > 0`),
    check(
      'usage_reservation_idempotency_key_shape',
      sql`${table.idempotencyKey} IS NULL OR ${table.idempotencyKey} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

export type UsageLedgerEntry = typeof usageLedgerEntry.$inferSelect;
export type UsageReservation = typeof usageReservation.$inferSelect;
export type UsageEntryType = (typeof usageEntryType.enumValues)[number];
export type UsageEntryDirection = (typeof usageEntryDirection.enumValues)[number];
export type UsageReservationStatus = (typeof usageReservationStatus.enumValues)[number];

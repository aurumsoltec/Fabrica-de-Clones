import { jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Idempotency table — `database-schema.md` §3.7, ADR-0030 (P7.05).
 *
 * Platform-owned: no `tenant_id` column, matching the documented schema
 * tuple exactly (`architecture.md` §7's "Client mutation API" surface keys
 * this on `actor_id` + `route`, not on tenant).
 */
export const idempotencyKey = pgTable(
  'idempotency_key',
  {
    key: text('key').notNull(),
    actorId: text('actor_id').notNull(),
    route: text('route').notNull(),
    requestHash: text('request_hash').notNull(),
    /** NULL until the owning transaction's effect completes (see `idempotency.ts`). */
    responseSnapshot: jsonb('response_snapshot'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.key, table.actorId, table.route] })],
);

export type IdempotencyKeyRow = typeof idempotencyKey.$inferSelect;

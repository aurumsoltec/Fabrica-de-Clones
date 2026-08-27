import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';

/**
 * Transactional outbox — `database-schema.md` §3.7, §5 (P7.01).
 *
 * ADR-0009: `domain_event` rows are written inside the same transaction as the
 * state change that produced them (AC-1), so an event can never claim
 * something the database did not record. The relay (P7.02) drains unpublished
 * rows independently.
 *
 * Nullable `tenant_id` (§2.1 exception, extended here): almost every row is a
 * tenant-scoped state change; NULL is reserved for platform-level events.
 * Unlike `audit_record`/`session`, the RLS policy's platform-scope clause is
 * NOT limited to NULL-tenant rows — see migration 0004 for why: the relay must
 * drain every tenant's unpublished events in one scan.
 */
export const domainEvent = pgTable(
  'domain_event',
  {
    id: uuid('id').primaryKey(),
    /** NULL = platform-level event. Most rows carry the acting tenant. */
    tenantId: uuid('tenant_id').references(() => tenant.id),
    /** A `DomainEventName` from `@vyra/contracts` (AC-3), validated at the repository boundary. */
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    correlationId: text('correlation_id').notNull(),
    /** The event or command that caused this one. Null at the root of a chain. */
    causationId: text('causation_id'),
    schemaVersion: integer('schema_version').notNull(),
    /** NULL until the relay's publish is broker-accepted (AC-2). */
    publishedAt: timestamp('published_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
  },
  (table) => [
    // The outbox drain: the relay scans exactly this partial index (P7.02).
    index('domain_event_unpublished_idx').on(table.publishedAt).where(sql`published_at IS NULL`),
    index('domain_event_tenant_idx').on(table.tenantId, table.occurredAt),
  ],
);

export type DomainEventRow = typeof domainEvent.$inferSelect;

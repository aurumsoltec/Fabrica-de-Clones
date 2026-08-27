import { sql } from 'drizzle-orm';
import { boolean, index, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

/**
 * Inbound webhook intake — `database-schema.md` §3.7, ADR-0031 (P7.06).
 *
 * Platform-owned: no `tenant_id` column, matching the documented schema tuple
 * exactly — a webhook arrives before any tenant is known; attribution happens
 * later, from the provider's own record, never from the payload (ADR-0031).
 *
 * `UNIQUE (provider, provider_event_id)` is the replay-protection mechanism
 * itself (AC-2, EX-P7-02): a duplicate delivery is a no-op `INSERT ... ON
 * CONFLICT DO NOTHING`, not an application-level check.
 */
export const webhookEvent = pgTable(
  'webhook_event',
  {
    id: uuid('id').primaryKey(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    signatureVerified: boolean('signature_verified').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    /** NULL until a consumer (reconciliation, or a future provider handler) processes it. */
    processedAt: timestamp('processed_at', { withTimezone: true }),
    payload: jsonb('payload').notNull(),
  },
  (table) => [
    unique('webhook_event_provider_event_idx').on(table.provider, table.providerEventId),
    // The "enqueue processing" set (provider-architecture.md §8 step 4):
    // mirrors domain_event's own unpublished-drain index rather than a
    // separate SQS publish, which ADR-0009 reserves for the outbox relay
    // alone (P7.02 AC-3 — no direct queue publish outside the relay).
    index('webhook_event_unprocessed_idx').on(table.processedAt).where(sql`processed_at IS NULL`),
  ],
);

export type WebhookEventRow = typeof webhookEvent.$inferSelect;

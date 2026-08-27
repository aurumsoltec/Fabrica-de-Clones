import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { contentItem } from './content';

/**
 * `scheduled_publication` — calendar entry (`database-schema.md` §3.6,
 * migration 0020, P8.07 T17-T20).
 *
 * `channelId` (`social_connection`, P13) is a forward reference; no Drizzle
 * FK declared, same convention as the other epic-boundary forward refs in
 * this schema.
 */

export const scheduledPublicationMode = pgEnum('scheduled_publication_mode', ['auto', 'manual']);
export const scheduledPublicationStatus = pgEnum('scheduled_publication_status', [
  'scheduled', 'publishing', 'published', 'failed', 'cancelled',
]);

export const scheduledPublication = pgTable(
  'scheduled_publication',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    contentItemId: uuid('content_item_id').notNull().references(() => contentItem.id),
    channelId: uuid('channel_id').notNull(),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(),
    mode: scheduledPublicationMode('mode').notNull().default('manual'),
    status: scheduledPublicationStatus('status').notNull().default('scheduled'),
    externalPostId: text('external_post_id'),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastErrorClass: text('last_error_class'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // I-SP2 companion — at most one non-cancelled schedule per (item, channel).
    uniqueIndex('scheduled_publication_live')
      .on(table.contentItemId, table.channelId)
      .where(sql`status <> 'cancelled'`),
    // The publication dispatcher (§6) selects due rows FOR UPDATE SKIP LOCKED.
    index('scheduled_publication_due_idx').on(table.scheduledFor).where(sql`status = 'scheduled'`),
    check('scheduled_publication_attempt_count_nonnegative', sql`${table.attemptCount} >= 0`),
  ],
);

export type ScheduledPublication = typeof scheduledPublication.$inferSelect;

import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { user } from './identity';

/**
 * In-app notifications — `database-schema.md` §3.7, ADR-0027 (P16.06).
 *
 * Tenant-scoped: every notification belongs to the tenant the recipient acts
 * within. `kind` is a closed enumeration matching `prd.md` FR-NT01's eight
 * named triggers exactly — adding a ninth trigger is a migration, the same
 * discipline every other closed set in this schema follows.
 */
export const notificationKind = pgEnum('notification_kind', [
  'script_awaiting_approval',
  'video_awaiting_approval',
  'generation_failed',
  'content_published',
  'low_provider_balance',
  'social_integration_expiring',
  'voice_clone_ready',
  'digital_twin_active',
]);

export const notificationStatus = pgEnum('notification_status', ['pending', 'sent', 'failed']);

export const notification = pgTable(
  'notification',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    kind: notificationKind('kind').notNull(),
    recipientRef: uuid('recipient_ref').notNull().references(() => user.id),
    payload: jsonb('payload').notNull(),
    status: notificationStatus('status').notNull().default('pending'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notification_tenant_recipient_idx').on(table.tenantId, table.recipientRef, table.createdAt),
    index('notification_tenant_status_idx').on(table.tenantId, table.status),
    check('notification_attempts_nonneg', sql`${table.attempts} >= 0`),
  ],
);

export type NotificationRow = typeof notification.$inferSelect;

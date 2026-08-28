import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { scheduledPublication } from './publication';
import { socialPlatform } from './social';

/**
 * `performance_snapshot` — `database-schema.md` §3.6, migration 0027
 * (P14.01, P14.03).
 *
 * I-PF1: every normalized column is nullable, no default — absence never
 * means zero. I-PF2: `raw_payload` is always populated; a row is written
 * only once a collection succeeds, so a "gap" (`performance.md` §5) is the
 * absence of a row, never a row with fabricated or null raw data.
 * `capturedBucket` is `text`, not a Postgres enum — P14.02 AC-2 requires the
 * window set to stay configuration, not a schema constant.
 */
export const performanceSnapshot = pgTable(
  'performance_snapshot',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    publicationId: uuid('publication_id').notNull().references(() => scheduledPublication.id),
    platform: socialPlatform('platform').notNull(),
    externalContentId: text('external_content_id').notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
    capturedBucket: text('captured_bucket').notNull(),
    views: bigint('views', { mode: 'number' }),
    reach: bigint('reach', { mode: 'number' }),
    likes: bigint('likes', { mode: 'number' }),
    comments: bigint('comments', { mode: 'number' }),
    shares: bigint('shares', { mode: 'number' }),
    saves: bigint('saves', { mode: 'number' }),
    watchTime: integer('watch_time'),
    avgWatchTime: integer('avg_watch_time'),
    engagement: numeric('engagement', { mode: 'number' }),
    rawPayload: jsonb('raw_payload').notNull().$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('performance_snapshot_bucket_idx').on(table.publicationId, table.capturedBucket),
    index('performance_snapshot_tenant_idx').on(table.tenantId),
    index('performance_snapshot_tenant_publication_idx').on(table.tenantId, table.publicationId),
    index('performance_snapshot_tenant_platform_idx').on(table.tenantId, table.platform),
    check('performance_snapshot_views_nonneg', sql`${table.views} IS NULL OR ${table.views} >= 0`),
    check('performance_snapshot_reach_nonneg', sql`${table.reach} IS NULL OR ${table.reach} >= 0`),
    check('performance_snapshot_likes_nonneg', sql`${table.likes} IS NULL OR ${table.likes} >= 0`),
    check('performance_snapshot_comments_nonneg', sql`${table.comments} IS NULL OR ${table.comments} >= 0`),
    check('performance_snapshot_shares_nonneg', sql`${table.shares} IS NULL OR ${table.shares} >= 0`),
    check('performance_snapshot_saves_nonneg', sql`${table.saves} IS NULL OR ${table.saves} >= 0`),
    check('performance_snapshot_watch_time_nonneg', sql`${table.watchTime} IS NULL OR ${table.watchTime} >= 0`),
    check(
      'performance_snapshot_avg_watch_time_nonneg',
      sql`${table.avgWatchTime} IS NULL OR ${table.avgWatchTime} >= 0`,
    ),
    check('performance_snapshot_engagement_nonneg', sql`${table.engagement} IS NULL OR ${table.engagement} >= 0`),
  ],
);

export type PerformanceSnapshot = typeof performanceSnapshot.$inferSelect;

import { sql } from 'drizzle-orm';
import { check, customType, date, index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

/**
 * `campaign`, `social_connection` — `database-schema.md` §3.6, migration
 * 0026 (P13.01, P13.02).
 */

export const campaign = pgTable(
  'campaign',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    name: text('name').notNull(),
    windowStart: date('window_start', { mode: 'string' }),
    windowEnd: date('window_end', { mode: 'string' }),
    objective: text('objective'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('campaign_tenant_idx').on(table.tenantId),
    check(
      'campaign_window_ordered',
      sql`${table.windowEnd} IS NULL OR ${table.windowStart} IS NULL OR ${table.windowEnd} >= ${table.windowStart}`,
    ),
  ],
);

export type Campaign = typeof campaign.$inferSelect;

export const socialPlatform = pgEnum('social_platform', ['instagram', 'facebook', 'tiktok']);
export const socialConnectionStatus = pgEnum('social_connection_status', [
  'connect', 'active', 'expiring', 'refreshed', 'revoked', 'invalid',
]);

/**
 * FF-10 / I-SP1 — no plaintext token column exists on this table by
 * construction: only `*_ciphertext bytea` columns hold token bytes.
 */
export const socialConnection = pgTable(
  'social_connection',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    platform: socialPlatform('platform').notNull(),
    externalAccountRef: text('external_account_ref').notNull(),
    scopes: text('scopes').array().notNull().default([]),
    accessTokenCiphertext: bytea('access_token_ciphertext').notNull(),
    refreshTokenCiphertext: bytea('refresh_token_ciphertext'),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }),
    status: socialConnectionStatus('status').notNull().default('connect'),
    healthCheckFailedReason: text('health_check_failed_reason'),
    connectedAt: timestamp('connected_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('social_connection_tenant_idx').on(table.tenantId),
    index('social_connection_expiring_idx')
      .on(table.tokenExpiresAt)
      .where(sql`status IN ('active', 'expiring')`),
    uniqueIndex('social_connection_live_account_idx')
      .on(table.tenantId, table.platform, table.externalAccountRef)
      .where(sql`status NOT IN ('revoked', 'invalid')`),
  ],
);

export type SocialConnection = typeof socialConnection.$inferSelect;

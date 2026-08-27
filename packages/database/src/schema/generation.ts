import { sql } from 'drizzle-orm';
import {
  check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { user } from './identity';
import { contentItem, mediaAsset } from './content';

/**
 * Generation & ingestion tables — `database-schema.md` §3.4, migration 0020
 * (P8.05, ADR-0034).
 *
 * I-GA2/I-GA3: `producedDurationSeconds` on `generationAttempt` is set only
 * on a completed billable generation and is never rewritten by an ingestion
 * problem — ingestion state lives on `assetIngestion` instead, which is why
 * these are two tables, not one.
 */

export const generationAttemptKind = pgEnum('generation_attempt_kind', ['voice', 'video']);
export const generationAttemptStatus = pgEnum('generation_attempt_status', [
  'pending', 'submitted', 'completed', 'failed',
]);

/** I-GA1 — one attempt maps to at most one provider submission. */
export const generationAttempt = pgTable(
  'generation_attempt',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    contentItemId: uuid('content_item_id').notNull().references(() => contentItem.id),
    attemptNumber: integer('attempt_number').notNull(),
    kind: generationAttemptKind('kind').notNull(),
    status: generationAttemptStatus('status').notNull().default('pending'),
    idempotencyKey: text('idempotency_key').notNull(),
    providerJobId: text('provider_job_id'),
    providerAssetRef: text('provider_asset_ref'),
    identityVersionRef: jsonb('identity_version_ref').notNull().default({}),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    /** I-GA2 — set only on a completed billable generation; sole input to usage commit. */
    producedDurationSeconds: integer('produced_duration_seconds'),
    failureClass: text('failure_class'),
  },
  (table) => [
    unique('generation_attempt_tenant_id_idempotency_key_key').on(table.tenantId, table.idempotencyKey),
    unique('generation_attempt_content_item_id_kind_attempt_number_key').on(
      table.contentItemId,
      table.kind,
      table.attemptNumber,
    ),
    index('generation_attempt_item_idx').on(table.tenantId, table.contentItemId),
    index('generation_attempt_status_idx').on(table.tenantId, table.status),
    check('generation_attempt_number_positive', sql`${table.attemptNumber} > 0`),
    check(
      'generation_attempt_duration_positive',
      sql`${table.producedDurationSeconds} IS NULL OR ${table.producedDurationSeconds} > 0`,
    ),
  ],
);

export type GenerationAttempt = typeof generationAttempt.$inferSelect;

/** `render_job` — video submission detail (T10). */
export const renderJob = pgTable(
  'render_job',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    attemptId: uuid('attempt_id').notNull().references(() => generationAttempt.id),
    providerRef: text('provider_ref').notNull(),
    engine: text('engine').notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    providerStatus: text('provider_status'),
    lastPolledAt: timestamp('last_polled_at', { withTimezone: true }),
  },
  (table) => [
    index('render_job_attempt_idx').on(table.tenantId, table.attemptId),
    index('render_job_polled_idx').on(table.lastPolledAt),
  ],
);

export type RenderJob = typeof renderJob.$inferSelect;

export const assetIngestionState = pgEnum('asset_ingestion_state', [
  'pending', 'retrying', 'succeeded', 'failed',
]);

/** `asset_ingestion` — VYRA-owned-storage copy tracking (T11a/T11b/T11c, ADR-0034). */
export const assetIngestion = pgTable(
  'asset_ingestion',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    attemptId: uuid('attempt_id').notNull().references(() => generationAttempt.id),
    providerAssetRef: text('provider_asset_ref').notNull(),
    state: assetIngestionState('state').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    mediaAssetId: uuid('media_asset_id').references(() => mediaAsset.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('asset_ingestion_tenant_id_attempt_id_key').on(table.tenantId, table.attemptId),
    index('asset_ingestion_pending_idx')
      .on(table.state)
      .where(sql`state IN ('pending', 'retrying')`),
    check('asset_ingestion_attempts_nonnegative', sql`${table.attempts} >= 0`),
  ],
);

export type AssetIngestion = typeof assetIngestion.$inferSelect;

export const qaPolicy = pgEnum('qa_policy', ['HUMAN_REQUIRED', 'AI_ASSISTED', 'AUTOMATED']);
export const qaVerdict = pgEnum('qa_verdict', ['pass', 'fail']);

/**
 * `qa_record` — the verdict T13/T14 write (ADR-0033). The rich `QARecord`
 * aggregate (findings workflow, reviewer assignment UI) is P12.01; this
 * table carries only what the transitions' precondition and effect need.
 */
export const qaRecord = pgTable(
  'qa_record',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    contentItemId: uuid('content_item_id').notNull().references(() => contentItem.id),
    attemptId: uuid('attempt_id').notNull().references(() => generationAttempt.id),
    policy: qaPolicy('policy').notNull().default('HUMAN_REQUIRED'),
    reviewerId: uuid('reviewer_id').notNull().references(() => user.id),
    verdict: qaVerdict('verdict').notNull(),
    findings: jsonb('findings').notNull().default({}),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('qa_record_attempt_id_key').on(table.attemptId),
    index('qa_record_item_idx').on(table.tenantId, table.contentItemId),
  ],
);

export type QaRecord = typeof qaRecord.$inferSelect;

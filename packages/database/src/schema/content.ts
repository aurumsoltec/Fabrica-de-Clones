import { sql } from 'drizzle-orm';
import {
  bigint, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp,
  unique, uuid, type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { tenant } from './tenancy';
import { user } from './identity';

/**
 * Content & generation-context tables — `database-schema.md` §3.4, migration
 * 0020 (P8.01, P8.02).
 *
 * `contentItem` is the workflow-carrying aggregate (I-CT1): its `state`
 * column is written only by the transition engine (`modules/workflow`),
 * enforced statically by FF-06 (P8.11) rather than by withholding the SQL
 * grant, because every other column here is legitimately written by other
 * paths (e.g. `mediaAssetId` by the ingestion path).
 */

export const mediaAssetKind = pgEnum('media_asset_kind', ['audio', 'video', 'thumbnail']);

/** I-MA1 — never served directly; access is via short-lived signed URLs. */
export const mediaAsset = pgTable(
  'media_asset',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    kind: mediaAssetKind('kind').notNull(),
    s3Key: text('s3_key').notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    durationSeconds: integer('duration_seconds'),
    checksum: text('checksum').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('media_asset_tenant_id_s3_key_key').on(table.tenantId, table.s3Key),
    index('media_asset_tenant_idx').on(table.tenantId),
    check('media_asset_bytes_positive', sql`${table.bytes} > 0`),
    check(
      'media_asset_duration_positive',
      sql`${table.durationSeconds} IS NULL OR ${table.durationSeconds} > 0`,
    ),
  ],
);

export type MediaAsset = typeof mediaAsset.$inferSelect;

/**
 * `content_request` — P8.01. ASM-CR01: only `objective` and `channel` are
 * mandatory (FR-CR03); everything else is optional by design, not omission.
 * Immutable once created — a request records what was asked for.
 */
export const contentRequest = pgTable(
  'content_request',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    objective: text('objective').notNull(),
    subject: text('subject'),
    channel: text('channel').notNull(),
    /** Forward reference to campaign (P13, out of scope); no FK declared. */
    campaignId: uuid('campaign_id'),
    references: jsonb('references').notNull().default([]),
    guidance: text('guidance'),
    format: text('format'),
    priority: text('priority'),
    desiredDate: date('desired_date'),
    requestedBy: uuid('requested_by').notNull().references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('content_request_tenant_idx').on(table.tenantId),
    index('content_request_campaign_idx')
      .on(table.tenantId, table.campaignId)
      .where(sql`campaign_id IS NOT NULL`),
  ],
);

export type ContentRequest = typeof contentRequest.$inferSelect;

/** `workflows-state-machines.md` §2.1 — the fixed state vocabulary. */
export const contentItemState = pgEnum('content_item_state', [
  'REQUESTED', 'BRIEFING', 'SCRIPTING', 'SCRIPT_REVIEW', 'SCRIPT_APPROVED',
  'VOICE_GENERATION', 'RENDER_QUEUED', 'RENDERING', 'INGESTING', 'QA',
  'VIDEO_REVIEW', 'READY', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'ARCHIVED',
  'REVISION_REQUESTED', 'REJECTED', 'FAILED', 'CANCELLED', 'BLOCKED',
]);

/** P8.02 AC-2 — distinguishes T11b's `ingestion_failed` from every T22 reason. */
export const contentItemBlockedReason = pgEnum('content_item_blocked_reason', [
  'ingestion_failed', 'consent_revoked', 'twin_revoked', 'voice_revoked',
  'subscription_suspended', 'entitlement_exhausted', 'script_revision_limit_exceeded',
]);

export const contentItem = pgTable(
  'content_item',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    requestId: uuid('request_id').notNull().references(() => contentRequest.id),
    state: contentItemState('state').notNull().default('REQUESTED'),
    currentScriptId: uuid('current_script_id').references((): AnyPgColumn => script.id),
    /** Forward reference to render_job (this epic's own generation.ts); no cross-file Drizzle FK, same convention as usage.ts. */
    currentRenderJobId: uuid('current_render_job_id'),
    mediaAssetId: uuid('media_asset_id').references(() => mediaAsset.id),
    /** Forward reference to campaign (P13, out of scope); no FK declared. */
    campaignId: uuid('campaign_id'),
    blockedReasonCode: contentItemBlockedReason('blocked_reason_code'),
    stateEnteredAt: timestamp('state_entered_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('content_item_tenant_state_idx').on(table.tenantId, table.state),
    index('content_item_request_idx').on(table.tenantId, table.requestId),
    check(
      'content_item_blocked_reason_consistent',
      sql`(state = 'BLOCKED' AND blocked_reason_code IS NOT NULL) OR
          (state <> 'BLOCKED' AND blocked_reason_code IS NULL)`,
    ),
  ],
);

export type ContentItem = typeof contentItem.$inferSelect;

/**
 * `context_snapshot` — the exact assembled context for one generation
 * (I-CT2): refs, not payload copies. `retrievalTraceId` (P9),
 * `promptVersionId`/`modelPolicyId` (P10) are forward references.
 */
export const contextSnapshot = pgTable(
  'context_snapshot',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    contentItemId: uuid('content_item_id').notNull().references(() => contentItem.id),
    identityVersionRefs: jsonb('identity_version_refs').notNull().default([]),
    retrievalTraceId: uuid('retrieval_trace_id'),
    promptVersionId: uuid('prompt_version_id'),
    modelPolicyId: uuid('model_policy_id'),
    channel: text('channel').notNull(),
    objective: text('objective').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** P10.03 AC-3 — the specific modelRef tier actually used, which may be a fallback (FF-09: opaque, never a vendor id). */
    resolvedModelRef: text('resolved_model_ref'),
    /** P10.01 AC-5 — truncation is recorded rather than silent. */
    truncated: boolean('truncated').notNull().default(false),
  },
  (table) => [index('context_snapshot_item_idx').on(table.tenantId, table.contentItemId)],
);

export type ContextSnapshot = typeof contextSnapshot.$inferSelect;

/** `briefing` — one per request (T02/T03). `promptVersionId` (P10) is a forward reference. */
export const briefing = pgTable(
  'briefing',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    requestId: uuid('request_id').notNull().references(() => contentRequest.id),
    body: text('body').notNull(),
    promptVersionId: uuid('prompt_version_id'),
    contextSnapshotId: uuid('context_snapshot_id').references(() => contextSnapshot.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('briefing_request_idx').on(table.tenantId, table.requestId)],
);

export type Briefing = typeof briefing.$inferSelect;

/** Versioned by insertion (T04/T06/T07) — a revision creates a new row, never edits one. */
export const scriptStatus = pgEnum('script_status', ['current', 'superseded', 'rejected']);

export const script = pgTable(
  'script',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    contentItemId: uuid('content_item_id').notNull().references(() => contentItem.id),
    versionNumber: integer('version_number').notNull(),
    body: text('body').notNull(),
    wordCount: integer('word_count').notNull(),
    estimatedDurationSeconds: integer('estimated_duration_seconds').notNull(),
    status: scriptStatus('status').notNull().default('current'),
    contextSnapshotId: uuid('context_snapshot_id').references(() => contextSnapshot.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('script_content_item_id_version_number_key').on(table.contentItemId, table.versionNumber),
    index('script_item_idx').on(table.tenantId, table.contentItemId),
    check('script_version_number_positive', sql`${table.versionNumber} > 0`),
    check('script_word_count_nonnegative', sql`${table.wordCount} >= 0`),
    check('script_duration_nonnegative', sql`${table.estimatedDurationSeconds} >= 0`),
  ],
);

export type Script = typeof script.$inferSelect;

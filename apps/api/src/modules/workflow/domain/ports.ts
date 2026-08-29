import type {
  ContentItemBlockedReason,
  ContentItemState,
  ProviderRef,
} from '@vyra/contracts';
import type { ContentItemRow } from './content-item';

/**
 * Repository ports for `workflow` (module 10) — every table T01-T23 touch
 * besides `content_request` (owned by `content`, module 8). Pure: no `pg`,
 * `drizzle-orm` or `@vyra/database` import (FF-04's `domain-is-pure` check).
 * Every method here takes primitive ids, never a `TenantTransaction` — the
 * one place that needs the raw transaction handle (the engine itself, to
 * call P6/P7's transactional primitives alongside these repositories) is
 * `application/transition-types.ts`'s `WorkflowUnitOfWorkWithTx`, not this
 * file.
 */

// ── content_item — the ONLY write path, FF-06's target (P8.11) ────────────

export interface ApplyContentItemStatePatch {
  state: ContentItemState;
  blockedReasonCode?: ContentItemBlockedReason | null;
  currentScriptId?: string | null;
  currentRenderJobId?: string | null;
  mediaAssetId?: string | null;
}

export interface ContentItemRepository {
  insert(record: { id: string; tenantId: string; requestId: string }): Promise<ContentItemRow>;
  findByIdForUpdate(tenantId: string, id: string): Promise<ContentItemRow | null>;
  findById(tenantId: string, id: string): Promise<ContentItemRow | null>;
  /** The sole sanctioned write to `content_item.state` (I-CT1, FF-06). */
  applyTransition(tenantId: string, id: string, patch: ApplyContentItemStatePatch): Promise<ContentItemRow>;
  delete(tenantId: string, id: string): Promise<void>;
}

// ── briefing, script, context_snapshot (T02-T07) ───────────────────────────

export interface BriefingRecord {
  id: string;
  requestId: string;
  body: string;
}

export interface ScriptRecord {
  id: string;
  contentItemId: string;
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  status: 'current' | 'superseded' | 'rejected';
}

export interface GenerationRepository {
  insertBriefing(record: { id: string; tenantId: string; requestId: string; body: string }): Promise<BriefingRecord>;
  findBriefing(tenantId: string, id: string): Promise<BriefingRecord | null>;
  insertScript(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    versionNumber: number;
    body: string;
    wordCount: number;
    estimatedDurationSeconds: number;
  }): Promise<ScriptRecord>;
  findScript(tenantId: string, id: string): Promise<ScriptRecord | null>;
  findCurrentScript(tenantId: string, contentItemId: string): Promise<ScriptRecord | null>;
  countScriptVersions(tenantId: string, contentItemId: string): Promise<number>;
  /** ADR-0037 (P22.03 AC-1) — `reason` is stored only alongside `status: 'rejected'`; a plain `superseded` carries none. */
  supersedeScript(tenantId: string, id: string, status: 'superseded' | 'rejected', reason?: string): Promise<void>;

  // ── generation_attempt (T08-T12) ──────────────────────────────────────
  insertGenerationAttempt(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    attemptNumber: number;
    kind: 'voice' | 'video';
    idempotencyKey: string;
    /** ADR-0037 (P22.03 AC-5) — the script version this attempt was generated from, when known at creation time. */
    scriptVersionId?: string | null;
  }): Promise<GenerationAttemptRecord>;
  findGenerationAttempt(tenantId: string, id: string): Promise<GenerationAttemptRecord | null>;
  findGenerationAttemptByIdempotencyKey(tenantId: string, idempotencyKey: string): Promise<GenerationAttemptRecord | null>;
  countGenerationAttempts(tenantId: string, contentItemId: string, kind: 'voice' | 'video'): Promise<number>;
  markGenerationAttemptSubmitted(tenantId: string, id: string, providerJobId: string): Promise<void>;
  markGenerationAttemptCompleted(
    tenantId: string,
    id: string,
    fields: { producedDurationSeconds: number; providerAssetRef: string | null },
  ): Promise<GenerationAttemptRecord>;
  markGenerationAttemptFailed(tenantId: string, id: string, failureClass: string): Promise<void>;

  // ── render_job (T10) ──────────────────────────────────────────────────
  insertRenderJob(record: {
    id: string;
    tenantId: string;
    attemptId: string;
    providerRef: ProviderRef;
    engine: string;
  }): Promise<RenderJobRecord>;

  // ── asset_ingestion (T11a-c) ───────────────────────────────────────────
  insertAssetIngestion(record: {
    id: string;
    tenantId: string;
    attemptId: string;
    providerAssetRef: string;
  }): Promise<AssetIngestionRecord>;
  findAssetIngestionByAttempt(tenantId: string, attemptId: string): Promise<AssetIngestionRecord | null>;
  markAssetIngestionSucceeded(tenantId: string, id: string, mediaAssetId: string): Promise<void>;
  markAssetIngestionFailed(tenantId: string, id: string, error: string): Promise<void>;
  incrementAssetIngestionAttempts(tenantId: string, id: string): Promise<AssetIngestionRecord>;

  // ── media_asset ────────────────────────────────────────────────────────
  insertMediaAsset(record: {
    id: string;
    tenantId: string;
    kind: 'audio' | 'video' | 'thumbnail';
    s3Key: string;
    bytes: number;
    checksum: string;
    durationSeconds: number | null;
  }): Promise<{ id: string }>;

  // ── qa_record (T13/T14) ───────────────────────────────────────────────
  insertQaRecord(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    attemptId: string;
    reviewerId: string;
    verdict: 'pass' | 'fail';
    findings: Record<string, unknown>;
  }): Promise<QaRecordRow>;
  findQaRecordByAttempt(tenantId: string, attemptId: string): Promise<QaRecordRow | null>;
}

export interface GenerationAttemptRecord {
  id: string;
  tenantId: string;
  contentItemId: string;
  attemptNumber: number;
  kind: 'voice' | 'video';
  status: 'pending' | 'submitted' | 'completed' | 'failed';
  idempotencyKey: string;
  providerJobId: string | null;
  providerAssetRef: string | null;
  producedDurationSeconds: number | null;
  failureClass: string | null;
  /** ADR-0037 (P22.03 AC-5) — `null` when not known at creation time (e.g. a system/reconciliation-originated attempt). */
  scriptVersionId: string | null;
}

export interface RenderJobRecord {
  id: string;
  attemptId: string;
  providerRef: ProviderRef;
  engine: string;
}

export interface AssetIngestionRecord {
  id: string;
  tenantId: string;
  attemptId: string;
  providerAssetRef: string;
  state: 'pending' | 'retrying' | 'succeeded' | 'failed';
  attempts: number;
  mediaAssetId: string | null;
}

export interface QaRecordRow {
  id: string;
  contentItemId: string;
  attemptId: string;
  reviewerId: string;
  verdict: 'pass' | 'fail';
}

// ── scheduled_publication (T17-T20) ────────────────────────────────────────

export interface ScheduledPublicationRecord {
  id: string;
  contentItemId: string;
  channelId: string;
  scheduledFor: Date;
  mode: 'auto' | 'manual';
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
  externalPostId: string | null;
  attemptCount: number;
}

export interface PublicationRepository {
  insert(record: {
    id: string;
    tenantId: string;
    contentItemId: string;
    channelId: string;
    scheduledFor: Date;
    mode: 'auto' | 'manual';
  }): Promise<ScheduledPublicationRecord>;
  findById(tenantId: string, id: string): Promise<ScheduledPublicationRecord | null>;
  findLiveByItemAndChannel(tenantId: string, contentItemId: string, channelId: string): Promise<ScheduledPublicationRecord | null>;
  markPublishing(tenantId: string, id: string): Promise<void>;
  markPublished(tenantId: string, id: string, externalPostId: string): Promise<void>;
  markFailed(tenantId: string, id: string, errorClass: string): Promise<void>;
  cancel(tenantId: string, id: string): Promise<void>;
  /** ADR-0037 (P22.08 AC-4) — moves an already-scheduled, still-`scheduled` (not yet dispatched) publication to a new time; a plain data update, never a `content_item.state` write (FF-06 unaffected). */
  reschedule(tenantId: string, id: string, scheduledFor: Date): Promise<ScheduledPublicationRecord | null>;
}

// ── audit (mirrors the P5 governance pattern) ───────────────────────────────

/**
 * `audit_record.actor_type` is the `user_type` enum (`'portal' | 'internal'`)
 * — there is no "system" member, and a system-triggered transition writes no
 * audit row at all (only a human-triggered one does): the `domain_event` this
 * same transaction emits (P8.10) is the system-action trail; `audit_record`
 * stays for actor accountability, matching P5's precedent (only actor-initiated
 * calls write one; a folded internal sub-step does not get its own row).
 */
export interface WorkflowAuditWriter {
  write(entry: {
    tenantId: string;
    actorUserId: string;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

/**
 * `content_request` — T01's own half of "create ContentRequest + ContentItem."
 * Written here, inside `workflow`'s transaction (AC-3: effect and state write
 * share one transaction), rather than through `content` module's
 * `ContentService` — a cross-module call opens its *own* transaction
 * (`ContentUnitOfWork.run`), which would split T01's single atomic effect in
 * two. `content` module still owns the table's *read* side (the portal's
 * `GET /content-requests` routes); this is the one sanctioned exception to
 * that ownership, for the one write path that must be transactional with the
 * `ContentItem` it creates alongside.
 */
export interface ContentRequestWriteRepository {
  insert(record: {
    id: string;
    tenantId: string;
    objective: string;
    subject: string | null;
    channel: string;
    campaignId: string | null;
    references: string[];
    guidance: string | null;
    format: string | null;
    priority: string | null;
    desiredDate: string | null;
    requestedBy: string;
  }): Promise<{ id: string }>;
}

export interface WorkflowRepositories {
  contentRequests: ContentRequestWriteRepository;
  items: ContentItemRepository;
  generation: GenerationRepository;
  publication: PublicationRepository;
  audit: WorkflowAuditWriter;
}

export const WORKFLOW_UNIT_OF_WORK = Symbol('WORKFLOW_UNIT_OF_WORK');
export const WORKFLOW_CATALOG_OPTIONS = Symbol('WORKFLOW_CATALOG_OPTIONS');

export interface WorkflowUnitOfWork {
  run<T>(tenantId: string, fn: (repos: WorkflowRepositories) => Promise<T>): Promise<T>;
}

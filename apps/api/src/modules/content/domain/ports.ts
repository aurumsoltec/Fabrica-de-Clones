import type { ContentItemBlockedReason, ContentItemState } from '@vyra/contracts';

/**
 * `content` (module 8, `architecture.md` §4) — "Requests, briefings, scripts,
 * items." Owns `content_request` end to end; `content_item` and everything
 * downstream of it (briefing, script, generation, QA, publication) is the
 * workflow-carrying state machine and is written exclusively by `workflow`
 * (module 10) — this module only reads them, for the portal-facing list/read
 * routes `api-contracts.md` §3.1/§3.2 describes.
 */

export interface ContentRequestRecord {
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
  createdAt: Date;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Read-only — see `content.service.ts`'s doc comment for why there is no `insert` here. */
export interface ContentRequestRepository {
  findById(tenantId: string, id: string): Promise<ContentRequestRecord | null>;
  list(tenantId: string, params: { cursor: string | null; limit: number }): Promise<Page<ContentRequestRecord>>;
}

/** `content_item`'s read shape — P8.02 AC-4: the item references its request, scripts and attempts. */
export interface ContentItemRecord {
  id: string;
  tenantId: string;
  requestId: string;
  state: ContentItemState;
  currentScriptId: string | null;
  currentRenderJobId: string | null;
  mediaAssetId: string | null;
  campaignId: string | null;
  blockedReasonCode: ContentItemBlockedReason | null;
  stateEnteredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ScriptSummary {
  id: string;
  contentItemId: string;
  versionNumber: number;
  status: 'current' | 'superseded' | 'rejected';
  wordCount: number;
  estimatedDurationSeconds: number;
  createdAt: Date;
  /** ADR-0037 (P22.03) — the version rail's diff needs each version's text, not only its metadata. */
  body: string;
  /** ADR-0037 (P22.03 AC-1) — non-null only when `status === 'rejected'`. */
  rejectionReason: string | null;
}

/**
 * ADR-0036 — the full read shape `GET /content-items/{id}/script` (P15.06)
 * needs: the text itself plus its provenance, over the same `script` +
 * `context_snapshot` rows `T04`/`T06`/`T07` already write. `provenance` is
 * `null` only for a script generated before `context_snapshot` linkage
 * existed (pre-P10) — never omitted silently.
 */
export interface ScriptProvenance {
  contextSnapshotId: string;
  retrievalTraceId: string | null;
  promptVersionId: string | null;
  resolvedModelRef: string | null;
}

export interface ScriptDetail {
  id: string;
  contentItemId: string;
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  status: 'current' | 'superseded' | 'rejected';
  createdAt: Date;
  provenance: ScriptProvenance | null;
}

export interface GenerationAttemptSummary {
  id: string;
  contentItemId: string;
  attemptNumber: number;
  kind: 'voice' | 'video';
  status: 'pending' | 'submitted' | 'completed' | 'failed';
  startedAt: Date;
  completedAt: Date | null;
  /** ADR-0037 (P22.03 AC-5) — the script version this attempt was generated from; `null` when not known. */
  scriptVersionNumber: number | null;
  /** ADR-0037 (P22.03 AC-5) — the ingested media asset this attempt produced, once ingestion completed; `null` until then. */
  mediaAssetId: string | null;
}

export interface ContentItemReadRepository {
  findById(tenantId: string, id: string): Promise<ContentItemRecord | null>;
  list(
    tenantId: string,
    params: { cursor: string | null; limit: number; state?: ContentItemState; campaignId?: string; channel?: string },
  ): Promise<Page<ContentItemRecord>>;
  listScriptVersions(tenantId: string, contentItemId: string): Promise<ScriptSummary[]>;
  listGenerationAttempts(tenantId: string, contentItemId: string): Promise<GenerationAttemptSummary[]>;
  /** The item's `currentScriptId` row, full text + provenance — `null` when the item has no script yet. */
  findCurrentScript(tenantId: string, contentItemId: string): Promise<ScriptDetail | null>;
  /** ADR-0037 (P22.02) — in-place edit of the current script version's `body`/derived fields. Caller has already verified the item's state permits authoring. */
  updateCurrentScriptBody(
    tenantId: string,
    contentItemId: string,
    body: string,
    wordCount: number,
    estimatedDurationSeconds: number,
  ): Promise<ScriptDetail>;
  /** ADR-0037 (P22.02 AC-6) — the single-writer script lock; `null` fields mean unlocked. */
  getScriptLock(tenantId: string, contentItemId: string): Promise<ScriptLock | null>;
  /** Sets or clears (`userId: null`) the lock unconditionally — the caller has already decided the transition is legal. */
  setScriptLock(tenantId: string, contentItemId: string, userId: string | null): Promise<ScriptLock>;
}

export interface ScriptLock {
  lockedBy: string | null;
  lockedAt: Date | null;
}

/** P15.06 AC-3 — the tenant's own script/video acceptance-step configuration (P8.09, migration 0021). */
export interface ApprovalPolicyReader {
  get(): Promise<{ scriptApprovalMode: 'MANUAL' | 'AUTO'; videoApprovalMode: 'MANUAL' | 'AUTO' }>;
}

/** ADR-0037 (P22.02) — `PATCH /studio/content-items/{id}/script` is a plain content update, not a `WorkflowEngine` transition, so this module writes its own `audit_record` (the same per-module-port pattern `digital-twin`/`governance`/`voice-identity` already use). */
export interface ContentAuditWriter {
  write(entry: {
    tenantId: string;
    actorUserId: string | null;
    actorType: 'portal' | 'internal';
    action: string;
    subjectId: string;
    correlationId: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

export interface ContentRepositories {
  requests: ContentRequestRepository;
  items: ContentItemReadRepository;
  approvalPolicy: ApprovalPolicyReader;
  audit: ContentAuditWriter;
}

export const CONTENT_UNIT_OF_WORK = Symbol('CONTENT_UNIT_OF_WORK');

export interface ContentUnitOfWork {
  run<T>(tenantId: string, fn: (repos: ContentRepositories) => Promise<T>): Promise<T>;
}

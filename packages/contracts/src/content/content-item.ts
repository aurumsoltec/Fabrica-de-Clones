import { z } from 'zod';

/**
 * `ContentItem` state vocabulary — `workflows-state-machines.md` §2.1 (P8.02).
 *
 * Fixed exactly as specified: no synonym, no shortcut state. `INGESTING`
 * exists so that "generated" (billable) and "stored in VYRA" are
 * distinguishable (ADR-0034, FR-WF02).
 */
export const CONTENT_ITEM_STATES = [
  'REQUESTED', 'BRIEFING', 'SCRIPTING', 'SCRIPT_REVIEW', 'SCRIPT_APPROVED',
  'VOICE_GENERATION', 'RENDER_QUEUED', 'RENDERING', 'INGESTING', 'QA',
  'VIDEO_REVIEW', 'READY', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'ARCHIVED',
  'REVISION_REQUESTED', 'REJECTED', 'FAILED', 'CANCELLED', 'BLOCKED',
] as const;
export const contentItemStateSchema = z.enum(CONTENT_ITEM_STATES);
export type ContentItemState = z.infer<typeof contentItemStateSchema>;

/**
 * P8.02 AC-2 — distinguishes T11b's `ingestion_failed` from every T22 reason
 * and from T07's own revision-limit block.
 */
export const CONTENT_ITEM_BLOCKED_REASONS = [
  'ingestion_failed',
  'consent_revoked',
  'twin_revoked',
  'voice_revoked',
  'subscription_suspended',
  'entitlement_exhausted',
  'script_revision_limit_exceeded',
] as const;
export const contentItemBlockedReasonSchema = z.enum(CONTENT_ITEM_BLOCKED_REASONS);
export type ContentItemBlockedReason = z.infer<typeof contentItemBlockedReasonSchema>;

/** `GET` response shape — `api-contracts.md` §3.2. */
export const contentItemSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  state: contentItemStateSchema,
  currentScriptId: z.string().uuid().nullable(),
  currentRenderJobId: z.string().uuid().nullable(),
  mediaAssetId: z.string().uuid().nullable(),
  campaignId: z.string().uuid().nullable(),
  blockedReasonCode: contentItemBlockedReasonSchema.nullable(),
  stateEnteredAt: z.string().datetime({ offset: true }),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type ContentItemView = z.infer<typeof contentItemSchema>;

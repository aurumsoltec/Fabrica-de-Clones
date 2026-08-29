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
  /**
   * P16.05 / OQ-P16-05 — `provider-cost-ledger.md` §5 states a depleted
   * balance moves affected items to `BLOCKED` via T22; `workflows-state-
   * machines.md`'s T22 precondition prose does not yet name it, which the
   * epic records as a documentation gap to reconcile, not a new behaviour.
   */
  'provider_balance_depleted',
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

/**
 * `GET /content-items/{id}` (Portal detail read) — ADR-0036 (P15.07 AC-4).
 * The tenant's own video acceptance-step configuration (P8.09), so the
 * screen can state "client acceptance was applied by policy" when AUTO,
 * rather than a silent MANUAL assumption. Not carried by `contentItemSchema`
 * itself — Studio's cross-tenant list/queue views have no single tenant
 * policy to attach to a row.
 */
export const contentItemDetailSchema = contentItemSchema.extend({
  tenantVideoApprovalMode: z.enum(['MANUAL', 'AUTO']),
});
export type ContentItemDetailView = z.infer<typeof contentItemDetailSchema>;

/**
 * `GET /content-items` query — `api-contracts.md` §3.2: "list (filter:
 * state, campaignId, channel)". `ContentService.listItems`/the repository
 * already accept `state`/`campaignId` (P8's read side); this schema was the
 * missing piece wiring them from the query string — the controller
 * previously validated only the generic `cursorPaginationQuerySchema`,
 * which silently strips any key it does not declare, so a filter query
 * param never reached the service at all (P15.08 AC-1).
 *
 * `channel` is not filterable: neither the service nor the repository
 * accepts it (`ContentItemRecord` carries no `channel` column — `channel`
 * lives on `ContentRequest`, not `ContentItem`), so it is deliberately
 * absent here rather than declared and silently ignored.
 */
export const listContentItemsQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  state: contentItemStateSchema.optional(),
  campaignId: z.string().uuid().optional(),
  /** `content_request.channel` (FR-CR03) — api-contracts.md §3.2's third allowlisted filter. */
  channel: z.string().min(1).optional(),
});
export type ListContentItemsQuery = z.infer<typeof listContentItemsQuerySchema>;

import type { ContentItemBlockedReason, ContentItemState } from '@vyra/contracts';

/**
 * `workflow`'s own view of `content_item` (module 10 owns every write to
 * this table — I-CT1, FF-06). Structurally similar to `content` module's
 * read-only `ContentItemRecord`, but declared independently: no module may
 * import another module's `domain/` internals (`architecture.md` §4.1 rule 2).
 */
export interface ContentItemRow {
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

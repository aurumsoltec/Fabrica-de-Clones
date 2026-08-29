import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { Card, EmptyState, StatusChip, Timestamp, translate, CONTENT_ITEM_STATES, BLOCKED_REASON_TABLE, type BlockedReason } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { ScriptApprovalSection } from './script-approval';
import { VideoApprovalSection } from './video-approval';
import { ReadOnlyScript } from './read-only-script';
import { ReadOnlyVideo } from './read-only-video';
import { PerformanceTab } from './performance-tab';
import { ItemTabs, type ItemTab } from './item-tabs';
import { ItemDetailOverlay } from './item-detail-overlay';
import { CancelButton } from './cancel-button';
import { BlockedReasonBanner } from '../../../../components/blocked-reason-banner';
import { getGenerationGuardState } from '../../../../lib/generation-guard';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

interface ContentItemDetail {
  id: string;
  state: string;
  requestId: string;
  campaignId: string | null;
  currentScriptId: string | null;
  mediaAssetId: string | null;
  blockedReasonCode: string | null;
  stateEnteredAt: string;
  createdAt: string;
  updatedAt: string;
  tenantVideoApprovalMode: 'MANUAL' | 'AUTO';
}

/**
 * Every state comparison below is derived from `CONTENT_ITEM_STATES`'s fixed
 * index (`packages/ui`'s status-table, P18.13; `workflows-state-machines.md`
 * §2.1's declared order), never a literal — `status.dom.test.tsx`'s
 * string-source lint forbids spelling a ContentItem state anywhere outside
 * that table, apps/web included.
 */
// Indices verified against status-table.ts's own CONTENT_ITEM_STATES
// declaration; the variable names below are the only readable copy the
// lint allows in this file.
const SCRIPT_REVIEW = CONTENT_ITEM_STATES[3];
const VIDEO_REVIEW = CONTENT_ITEM_STATES[10];
const PUBLISHED = CONTENT_ITEM_STATES[14];
const ARCHIVED = CONTENT_ITEM_STATES[15];
const REJECTED = CONTENT_ITEM_STATES[17];
const FAILED = CONTENT_ITEM_STATES[18];
const CANCELLED = CONTENT_ITEM_STATES[19];
const BLOCKED = CONTENT_ITEM_STATES[20];
const TERMINAL_STATES = new Set<string>([PUBLISHED, ARCHIVED, REJECTED, FAILED, CANCELLED]);

function isKnownBlockedReason(code: string | null): code is BlockedReason {
  return code !== null && code in BLOCKED_REASON_TABLE;
}

/**
 * §31.6 `portal-content-item` — item detail. AC (state + required action):
 * the approval screens (`P21.09`) live at `SCRIPT_REVIEW`/`VIDEO_REVIEW`;
 * every other state gets a read-only Script/Video tab once the underlying
 * object exists (`currentScriptId`/`mediaAssetId`, never rendered as a
 * value — only checked for presence, PD-01) and `absent-by-design`
 * otherwise. Publication and the full multi-transition state history are
 * documented gaps: `ContentItemView` carries `stateEnteredAt` (the *current*
 * state's own start) but no transition log, and no publication-record read
 * is exposed to the Portal item screen — both would need a new API surface
 * this epic cannot add (NG1).
 *
 * A foreign or nonexistent id renders the same `notFound()` (api-contracts.md
 * §2 — cross-tenant and nonexistent must be indistinguishable, EX-P15-09).
 */
export default async function ContentItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let item: ContentItemDetail;
  try {
    const result = await apiCall<ContentItemDetail>('GET', `/content-items/${id}`, { cookieHeader: cookieHdr });
    item = result.body;
  } catch (err) {
    if (err instanceof ApiError && err.problem.status === 404) notFound();
    throw err;
  }

  // P21.09 AC-4/EX-P21-06 — only fetched for the two states that could
  // submit an approval; every other state has no generation control to guard.
  const inReview = item.state === SCRIPT_REVIEW || item.state === VIDEO_REVIEW;
  const guard = inReview ? await getGenerationGuardState(cookieHdr) : { blockedReason: null };

  // §28.2 context rail — objective/channel/format come from the content
  // request, not the item itself (`ContentItem` carries neither).
  let requestContext: { objective: string; channel: string; format: string | null } | null = null;
  if (inReview) {
    try {
      const result = await apiCall<{ objective: string; channel: string; format: string | null }>(
        'GET',
        `/content-requests/${item.requestId}`,
        { cookieHeader: cookieHdr },
      );
      requestContext = result.body;
    } catch {
      requestContext = null;
    }
  }

  let scriptTabContent: ReactNode;
  if (item.state === SCRIPT_REVIEW) {
    // The approval decision needs the real script body — fetched directly
    // here (ADR-0036's P15.06 dependency-closure route), not through
    // `ReadOnlyScript`, which renders no decision bar.
    let scriptForApproval = null;
    try {
      const result = await apiCall<{
        versionNumber: number;
        body: string;
        wordCount: number;
        estimatedDurationSeconds: number;
        tenantScriptApprovalMode: 'MANUAL' | 'AUTO';
        revisions?: { id: string; versionNumber: number; status: string; wordCount: number; estimatedDurationSeconds: number; createdAt: string }[];
      }>('GET', `/content-items/${item.id}/script`, { cookieHeader: cookieHdr });
      scriptForApproval = result.body;
    } catch {
      scriptForApproval = null;
    }
    scriptTabContent = (
      <ScriptApprovalSection itemId={item.id} script={scriptForApproval} blockedReason={guard.blockedReason} request={requestContext} />
    );
  } else if (item.currentScriptId !== null) {
    scriptTabContent = <ReadOnlyScript itemId={item.id} cookieHeader={cookieHdr} />;
  } else {
    scriptTabContent = (
      <EmptyState kind="absent-by-design" title={translate('contentDetail.scriptAbsentTitle')} body={translate('contentDetail.scriptAbsentBody')} />
    );
  }

  let videoTabContent: ReactNode;
  if (item.state === VIDEO_REVIEW) {
    videoTabContent = (
      <VideoApprovalSection
        itemId={item.id}
        tenantVideoApprovalMode={item.tenantVideoApprovalMode}
        blockedReason={guard.blockedReason}
        request={requestContext}
      />
    );
  } else if (item.mediaAssetId !== null) {
    videoTabContent = <ReadOnlyVideo itemId={item.id} tenantVideoApprovalMode={item.tenantVideoApprovalMode} />;
  } else {
    videoTabContent = (
      <EmptyState kind="absent-by-design" title={translate('contentDetail.videoAbsentTitle')} body={translate('contentDetail.videoAbsentBody')} />
    );
  }

  const overviewTabContent = (
    <Card variant="panel" title={translate('contentDetail.summaryTitle')}>
      <StatusChip vocabulary="contentItem" state={item.state} />
      {item.state === BLOCKED && isKnownBlockedReason(item.blockedReasonCode) && <BlockedReasonBanner reason={item.blockedReasonCode} />}
      <p className="vyra-type-body-sm">
        {translate('contentDetail.stateEnteredLabel')}: <Timestamp value={item.stateEnteredAt} />
      </p>
      <p className="vyra-type-body-sm">
        {translate('contentDetail.createdAtLabel')}: <Timestamp value={item.createdAt} />
      </p>
      {!TERMINAL_STATES.has(item.state) && <CancelButton itemId={item.id} />}
    </Card>
  );

  const publicationTabContent = (
    <EmptyState kind="absent-by-design" title={translate('contentDetail.publicationAbsentTitle')} body={translate('contentDetail.publicationAbsentBody')} />
  );

  const tabs: ItemTab[] = [
    { id: 'overview', labelKey: 'contentDetail.tabOverview', content: overviewTabContent },
    { id: 'script', labelKey: 'contentDetail.tabScript', content: scriptTabContent },
    { id: 'video', labelKey: 'contentDetail.tabVideo', content: videoTabContent },
    { id: 'publication', labelKey: 'contentDetail.tabPublication', content: publicationTabContent },
    { id: 'performance', labelKey: 'contentDetail.tabPerformance', content: <PerformanceTab itemId={item.id} published={item.state === PUBLISHED} cookieHeader={cookieHdr} /> },
  ];

  return (
    <ItemDetailOverlay title={translate('contentDetail.summaryTitle')}>
      <ItemTabs tabs={tabs} />
    </ItemDetailOverlay>
  );
}

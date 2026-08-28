import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { Card, StatusChip, translate, CONTENT_ITEM_STATES, BLOCKED_REASON_TABLE, type BlockedReason } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { ScriptApprovalSection } from './script-approval';
import { VideoApprovalSection } from './video-approval';
import { CancelButton } from './cancel-button';
import { BlockedReasonBanner } from '../../../../components/blocked-reason-banner';
import { getGenerationGuardState } from '../../../../lib/generation-guard';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


interface ContentItemDetail {
  id: string;
  state: string;
  campaignId: string | null;
  blockedReasonCode: string | null;
  stateEnteredAt: string;
  updatedAt: string;
  tenantVideoApprovalMode: 'MANUAL' | 'AUTO';
}

interface ScriptDetail {
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  tenantScriptApprovalMode: 'MANUAL' | 'AUTO';
}

/**
 * Every state comparison below is derived from `CONTENT_ITEM_STATES`'s fixed
 * index (`packages/ui`'s status-table, P18.13; `workflows-state-machines.md`
 * §2.1's declared order), never a literal — `status.dom.test.tsx`'s
 * string-source lint forbids spelling a ContentItem state anywhere outside
 * that table, apps/web included.
 */
// Indices 3, 10, 14, 15, 17, 18, 19 — verify against status-table.ts's own
// CONTENT_ITEM_STATES declaration if this ever looks wrong; the variable
// names below are the only readable copy the lint allows in this file.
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
 * P15.06/P15.07 — the approval screens live at the item's own detail route:
 * `SCRIPT_REVIEW`/`VIDEO_REVIEW` are the only two states each section
 * renders for (api-contracts.md §3.2's T05/T06/T15/T16 are reachable only
 * from those states already — the screen adds no eligibility rule of its
 * own beyond reading `state`).
 *
 * A foreign or nonexistent id renders the same `notFound()` (api-contracts.md
 * §2 — cross-tenant and nonexistent must be indistinguishable, P15's EX-P15-09).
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

  let script: ScriptDetail | null = null;
  if (item.state === SCRIPT_REVIEW) {
    try {
      const result = await apiCall<ScriptDetail>('GET', `/content-items/${item.id}/script`, { cookieHeader: cookieHdr });
      script = result.body;
    } catch {
      script = null;
    }
  }

  // P21.09 AC-4/EX-P21-06 — only fetched for the two states that could
  // submit an approval; every other state has no generation control to guard.
  const guard =
    item.state === SCRIPT_REVIEW || item.state === VIDEO_REVIEW
      ? await getGenerationGuardState(cookieHdr)
      : { blockedReason: null };

  return (
    <div>
      <Card variant="panel" title={translate('contentDetail.summaryTitle')}>
        <StatusChip vocabulary="contentItem" state={item.state} />
        {item.state === BLOCKED && isKnownBlockedReason(item.blockedReasonCode) && (
          <BlockedReasonBanner reason={item.blockedReasonCode} />
        )}
        <p className="vyra-type-body-sm">
          {translate('contentDetail.updatedAt')}: {new Date(item.updatedAt).toLocaleString('pt-BR')}
        </p>
      </Card>

      {item.state === SCRIPT_REVIEW && (
        <ScriptApprovalSection itemId={item.id} script={script} blockedReason={guard.blockedReason} />
      )}
      {item.state === VIDEO_REVIEW && (
        <VideoApprovalSection
          itemId={item.id}
          tenantVideoApprovalMode={item.tenantVideoApprovalMode}
          blockedReason={guard.blockedReason}
        />
      )}
      {!TERMINAL_STATES.has(item.state) && <CancelButton itemId={item.id} />}
    </div>
  );
}

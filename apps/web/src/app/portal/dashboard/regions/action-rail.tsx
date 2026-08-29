import { cookies } from 'next/headers';
import Link from 'next/link';
import { ActionCard, Banner, Skeleton, StatusChip, Timestamp, translate, BLOCKED_REASON_TABLE, type BlockedReason } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { SCRIPT_REVIEW, VIDEO_REVIEW, FAILED, BLOCKED } from '../../../../lib/content-item-states';
import { errorPresentation } from '../../../../lib/error-presentation';
import { ProblemsBanner } from './problems-banner';

/**
 * §31.3 row 1 — the action rail (AC-2) and, above it, the danger banner for
 * `BLOCKED`/`FAILED` items (AC-5). One region, one boundary: both read from
 * the same `GET /content-items` call, so a slow performance/pipeline region
 * elsewhere on the page never delays this one (AC-3, EX-P21-15) and this one
 * never makes two round trips for what is conceptually one "needs you /
 * something's wrong" concern.
 *
 * §21.2 — `SCRIPT_REVIEW`/`VIDEO_REVIEW` are the *only* two states where the
 * client is the bottleneck, and the only lime elements this screen renders
 * (via `StatusChip`'s own `active` tone) — nothing else here uses that tone.
 */

interface ContentItemRow {
  id: string;
  state: string;
  blockedReasonCode: string | null;
  updatedAt: string;
}

function isKnownBlockedReason(code: string | null): code is BlockedReason {
  return code !== null && code in BLOCKED_REASON_TABLE;
}

export async function ActionRail() {
  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let rows: ContentItemRow[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ContentItemRow[] }>('GET', '/content-items?limit=50', { cookieHeader });
    rows = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return <Banner scope="region" tone="error" message={`${presentation?.message} ${presentation?.nextAction}`} />;
  }

  const reviewItems = rows.filter((r) => r.state === SCRIPT_REVIEW || r.state === VIDEO_REVIEW);
  const problemItems = rows.filter((r) => r.state === FAILED || (r.state === BLOCKED && isKnownBlockedReason(r.blockedReasonCode)));

  return (
    <div className="vyra-dashboard-action-rail">
      {problemItems.length > 0 && <ProblemsBanner count={problemItems.length} />}

      {/* AC-1: absent, not empty, when nothing is pending — no wrapping region renders at all. */}
      {reviewItems.length > 0 && (
        <ul className="vyra-dashboard-action-rail-list">
          {reviewItems.map((item) => (
            <li key={item.id}>
              <ActionCard
                title={translate('dashboard.actionRailItemTitle')}
                primaryAction={
                  <Link href={`/portal/content/${item.id}`} className="vyra-button vyra-button-primary">
                    {translate('dashboard.actionRailReview')}
                  </Link>
                }
              >
                <StatusChip vocabulary="contentItem" state={item.state} />
                <Timestamp value={item.updatedAt} />
              </ActionCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ActionRailSkeleton() {
  return (
    <Skeleton loading>
      <div className="vyra-dashboard-action-rail" data-skeleton-region="action-rail">
        <ul className="vyra-dashboard-action-rail-list">
          <li className="vyra-skeleton-card" />
          <li className="vyra-skeleton-card" />
        </ul>
      </div>
    </Skeleton>
  );
}

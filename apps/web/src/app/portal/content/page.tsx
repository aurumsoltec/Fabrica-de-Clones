import Link from 'next/link';
import { cookies } from 'next/headers';
import { Select, translate, CONTENT_ITEM_STATES } from '@vyra/ui';
import { ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { fetchAllContentItems, computeLaneCounts } from '../../../lib/content-items';
import { LANE_DEFINITIONS, BLOCKED, FAILED } from '../../../lib/content-item-states';
import { readPipelineViewCookie, type PipelineView } from '../../../lib/view-preference';
import { ContentItemsGrid, type ContentItemRow } from './content-items-grid';
import { PipelineBoard } from './pipeline-board';
import { ViewSwitch } from './view-switch';
import { RequestedItemToast } from './requested-item-toast';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/**
 * §26.1/§31.5 `portal-content` — pipeline and tracking. AC-1: two views over
 * one dataset, the URL is authoritative for the current render, a cookie
 * persists the choice across visits (`lib/view-preference.ts`). AC-2: the
 * five §26.2 lanes with server-total counts (`fetchAllContentItems` walks
 * every page — no count endpoint exists, NG1). AC-3: `FAILED`/`BLOCKED`
 * render in place with a danger treatment and a problems filter chip, never
 * a separate lane or tab.
 *
 * The table's `state` filter is real (`api-contracts.md` §3.2 names it
 * explicitly); a `channel` filter is deliberately absent —
 * `listContentItemsQuerySchema`'s own comment states the repository has no
 * `channel` column on `ContentItem` to filter by, so the P15.08 predecessor
 * of this screen sent a filter the API silently ignored. Removed rather
 * than perpetuated.
 */
export default async function ContentTrackingPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; state?: string; problems?: string; requested?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let allRows: ContentItemRow[] = [];
  let truncated = false;
  let loadError: string | null = null;
  try {
    const result = await fetchAllContentItems(cookieHdr);
    allRows = result.rows;
    truncated = result.truncated;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <div>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </div>
    );
  }

  const urlView = params.view === 'board' || params.view === 'table' ? params.view : null;
  const cookieView = await readPipelineViewCookie();
  const view: PipelineView = urlView ?? cookieView ?? 'board';

  const { problemsCount } = computeLaneCounts(allRows);
  const problems = allRows.filter((r) => r.state === FAILED || r.state === BLOCKED);
  const lanes = Object.fromEntries(
    LANE_DEFINITIONS.map((lane) => [lane.id, allRows.filter((r) => (lane.states as readonly string[]).includes(r.state))]),
  ) as Record<(typeof LANE_DEFINITIONS)[number]['id'], ContentItemRow[]>;

  // The table's `state` filter is real (`api-contracts.md` §3.2), applied
  // here over the already-fully-fetched set rather than a second server
  // round trip — `fetchAllContentItems` already walked every page for the
  // lane counts, so a dedicated filtered fetch would only add latency.
  const tableRows =
    params.state && (CONTENT_ITEM_STATES as readonly string[]).includes(params.state)
      ? allRows.filter((r) => r.state === params.state)
      : allRows;

  return (
    <div>
      {params.requested && <RequestedItemToast itemId={params.requested} />}

      <div className="vyra-content-context-bar">
        <Link href="/portal/content/new" className="vyra-button vyra-button-primary">
          {translate('contentRequest.newCta')}
        </Link>
        <ViewSwitch current={view} />
        {problemsCount > 0 && (
          <a
            href={view === 'board' ? '#vyra-pipeline-problems' : '/portal/content?view=board#vyra-pipeline-problems'}
            className="vyra-pipeline-problems-chip"
            data-tone="danger"
          >
            {translate('pipeline.problemsChip', undefined, { count: problemsCount })}
          </a>
        )}
        {view === 'table' && (
          <form method="get" className="vyra-content-filter-form">
            <input type="hidden" name="view" value="table" />
            <Select
              name="state"
              label={translate('contentTracking.filterState')}
              defaultValue={params.state ?? ''}
              options={[{ value: '', label: translate('contentTracking.filterAll') }, ...CONTENT_ITEM_STATES.map((s) => ({ value: s, label: s }))]}
            />
            <button type="submit" className="vyra-button vyra-button-secondary">
              {translate('contentTracking.applyFilter')}
            </button>
          </form>
        )}
      </div>

      {truncated && <p className="vyra-type-body-sm">{translate('pipeline.truncatedNotice')}</p>}

      {view === 'board' ? (
        <PipelineBoard lanes={lanes} problems={problems} />
      ) : (
        <ContentItemsGrid rows={tableRows} status={tableRows.length === 0 ? 'empty' : 'ready'} />
      )}
    </div>
  );
}

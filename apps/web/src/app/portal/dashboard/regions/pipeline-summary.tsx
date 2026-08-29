import { cookies } from 'next/headers';
import Link from 'next/link';
import { Card, EmptyState, Skeleton, translate, type StringKey } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { LANE_DEFINITIONS, laneForState, type LaneId } from '../../../../lib/content-item-states';

/**
 * §31.3 row 3, 8-col — a compact read of the §26.2 five-lane grouping,
 * linking into the full pipeline board (`P21.05`) rather than reimplementing
 * it here (this epic's own NG5). Own streaming boundary (AC-3).
 */

const LANE_LABEL_KEY: Readonly<Record<LaneId, StringKey>> = {
  requested: 'dashboard.laneRequested',
  'your-review': 'dashboard.laneYourReview',
  'in-production': 'dashboard.laneInProduction',
  'ready-scheduled': 'dashboard.laneReadyScheduled',
  closed: 'dashboard.laneClosed',
};

interface ContentItemRow {
  id: string;
  state: string;
}

export async function PipelineSummary() {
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
    return (
      <Card variant="panel" title={translate('dashboard.pipelineTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (rows.length === 0) {
    return (
      <Card variant="panel" title={translate('dashboard.pipelineTitle')}>
        <EmptyState kind="absent-by-design" title={translate('dashboard.pipelineEmptyTitle')} body={translate('dashboard.pipelineEmpty')} />
      </Card>
    );
  }

  const counts = new Map<LaneId, number>();
  for (const row of rows) {
    const lane = laneForState(row.state);
    if (lane === null) continue; // FAILED/BLOCKED — §26.2, no lane, surfaced by the action-rail banner instead.
    counts.set(lane, (counts.get(lane) ?? 0) + 1);
  }

  return (
    <Card variant="panel" title={translate('dashboard.pipelineTitle')}>
      <ul className="vyra-dashboard-pipeline-summary-list">
        {LANE_DEFINITIONS.map((lane) => (
          <li key={lane.id}>
            <Link href={`/portal/content?lane=${lane.id}`} className="vyra-dashboard-pipeline-summary-row">
              <span className="vyra-type-body-md">{translate(LANE_LABEL_KEY[lane.id])}</span>
              <span className="vyra-type-metric-md" data-tabular="true">
                {counts.get(lane.id) ?? 0}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function PipelineSummarySkeleton() {
  return (
    <Skeleton loading>
      <div data-skeleton-region="pipeline-summary">
        <Card variant="panel" title={translate('dashboard.pipelineTitle')}>
          <ul className="vyra-dashboard-pipeline-summary-list">
            <li className="vyra-skeleton-row" />
            <li className="vyra-skeleton-row" />
            <li className="vyra-skeleton-row" />
          </ul>
        </Card>
      </div>
    </Skeleton>
  );
}

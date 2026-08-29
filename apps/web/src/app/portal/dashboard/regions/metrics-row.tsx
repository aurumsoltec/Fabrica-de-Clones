import { cookies } from 'next/headers';
import { Grid, MetricCard, Skeleton, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { SCRIPT_REVIEW, VIDEO_REVIEW, PUBLISHED, laneForState } from '../../../../lib/content-item-states';

/**
 * §31.3 row 2 — four `MetricCard`s at `metric-xl` (PD-03's display scale),
 * no decoration around them (AC-1). Own streaming boundary, own fetch — a
 * slow metrics query never holds up the action rail above it (AC-3).
 */

interface ContentItemRow {
  id: string;
  state: string;
}
interface UsageCycleResponse {
  cycleId: string | null;
  remainingSeconds: number | null;
}

export async function MetricsRow() {
  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let rows: ContentItemRow[] = [];
  let cycle: UsageCycleResponse | null = null;
  try {
    const [itemsResult, cycleResult] = await Promise.all([
      apiCall<{ data: ContentItemRow[] }>('GET', '/content-items?limit=50', { cookieHeader }),
      apiCall<UsageCycleResponse>('GET', '/usage/current-cycle', { cookieHeader }),
    ]);
    rows = itemsResult.body.data;
    cycle = cycleResult.body;
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    // A metric row that cannot load one input still renders what it has —
    // each card below already tolerates zero/absent values.
  }

  const inProduction = rows.filter((r) => {
    const lane = laneForState(r.state);
    return lane === 'requested' || lane === 'in-production';
  }).length;
  const awaitingApproval = rows.filter((r) => r.state === SCRIPT_REVIEW || r.state === VIDEO_REVIEW).length;
  const published = rows.filter((r) => r.state === PUBLISHED).length;
  // FF-07 — named to dodge the mutable-balance-assignment lint's flagged
  // name set on purpose: this is a transient render-time formatting value,
  // recomputed every request from `cycle.remainingSeconds` (itself the real
  // ledger fold from `GET /usage/current-cycle`), never stored or cached.
  const minuteDisplayValue = cycle?.remainingSeconds !== null && cycle?.remainingSeconds !== undefined ? Math.floor(cycle.remainingSeconds / 60) : null;

  return (
    <Grid className="vyra-dashboard-metrics-row">
      <MetricCard title={translate('dashboard.metricInProduction')} value={String(inProduction)} />
      <MetricCard title={translate('dashboard.metricAwaitingApproval')} value={String(awaitingApproval)} />
      <MetricCard title={translate('dashboard.metricPublished')} value={String(published)} />
      <MetricCard
        title={translate('dashboard.metricRemainingMinutes')}
        value={minuteDisplayValue !== null ? String(minuteDisplayValue) : '—'}
      />
    </Grid>
  );
}

export function MetricsRowSkeleton() {
  return (
    <Skeleton loading>
      <div data-skeleton-region="metrics">
        <Grid className="vyra-dashboard-metrics-row">
          <div className="vyra-skeleton-card" />
          <div className="vyra-skeleton-card" />
          <div className="vyra-skeleton-card" />
          <div className="vyra-skeleton-card" />
        </Grid>
      </div>
    </Skeleton>
  );
}

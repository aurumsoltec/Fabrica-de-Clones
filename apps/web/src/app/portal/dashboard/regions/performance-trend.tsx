import { cookies } from 'next/headers';
import Link from 'next/link';
import { Card, EmptyState, Skeleton, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * §31.3 row 4, 8-col — a light recent-performance read. The trend *chart*
 * itself (multi-line, per-channel, gap-aware) is `P21.08`'s explicit scope
 * ("Performance chart internals" is this story's own "Out of scope" line);
 * this region reads the same zero-provider-call snapshot route (`FF-16`)
 * and shows a real, small teaser rather than reimplementing the chart here.
 * Own streaming boundary (AC-3).
 */

interface PerformanceEntry {
  views: number | null;
  engagement: number | null;
}

export async function PerformanceTrend() {
  const jar = await cookies();
  const cookieHeader = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let entries: PerformanceEntry[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: PerformanceEntry[] }>('GET', '/performance?window=7d', { cookieHeader });
    entries = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('dashboard.performanceTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (entries.length === 0) {
    return (
      <Card variant="panel" title={translate('dashboard.performanceTitle')}>
        <EmptyState kind="absent-by-design" title={translate('dashboard.performanceAbsentTitle')} body={translate('dashboard.performanceAbsentBody')} />
      </Card>
    );
  }

  const totalViews = entries.reduce((sum, e) => sum + (e.views ?? 0), 0);
  const totalEngagement = entries.reduce((sum, e) => sum + (e.engagement ?? 0), 0);

  return (
    <Card variant="panel" title={translate('dashboard.performanceTitle')}>
      <p className="vyra-type-body-sm">{translate('chart.indicative')}</p>
      <p className="vyra-type-metric-lg" data-tabular="true">
        {translate('dashboard.performanceViews', undefined, { count: totalViews })}
      </p>
      <p className="vyra-type-body-md">{translate('dashboard.performanceEngagement', undefined, { count: Math.round(totalEngagement) })}</p>
      <Link href="/portal/performance" className="vyra-button vyra-button-secondary">
        {translate('dashboard.performanceViewAll')}
      </Link>
    </Card>
  );
}

export function PerformanceTrendSkeleton() {
  return (
    <Skeleton loading>
      <div data-skeleton-region="performance-trend">
        <Card variant="panel" title={translate('dashboard.performanceTitle')}>
          <div className="vyra-skeleton-row" />
        </Card>
      </div>
    </Skeleton>
  );
}

import { cookies } from 'next/headers';
import { Card, MultiLineChart, TextInput, translate, type ChartSeries } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

interface PerformanceEntry {
  id: string;
  platform: string;
  capturedBucket: string;
  capturedAt: string;
  views: number | null;
}

/**
 * P15.16 — `GET /studio/performance?tenantId=&...` (ADR-0036) is real: the
 * same snapshot-backed read as Portal's own `GET /performance` (FF-16: zero
 * provider calls), with an explicit `tenantId` a role-gated Studio operator
 * names.
 */
export default async function StudioPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const lookupForm = (
    <form method="get" className="vyra-content-filter-form">
      <TextInput name="tenantId" label={translate('studioPerformance.tenantIdLabel')} defaultValue={params.tenantId ?? ''} required />
      <button type="submit" className="vyra-button vyra-button-secondary">
        {translate('studioPerformance.lookupSubmit')}
      </button>
    </form>
  );

  if (!params.tenantId) {
    return (
      <Card variant="panel" title={translate('studioPerformance.title')}>
        {lookupForm}
        <p className="vyra-type-body-md">{translate('studioPerformance.empty')}</p>
      </Card>
    );
  }

  let entries: PerformanceEntry[] = [];
  let loadError: string | null = null;
  try {
    const query = new URLSearchParams({ tenantId: params.tenantId });
    const result = await apiCall<{ data: PerformanceEntry[] }>('GET', `/studio/performance?${query.toString()}`, {
      cookieHeader: cookieHdr,
    });
    entries = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('performance.loadErrorTitle')}>
        {lookupForm}
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (entries.length === 0) {
    return (
      <Card variant="panel" title={translate('studioPerformance.title')}>
        {lookupForm}
        <p className="vyra-type-body-md">{translate('studioPerformance.empty')}</p>
      </Card>
    );
  }

  const byPlatform = new Map<string, PerformanceEntry[]>();
  for (const entry of entries) {
    const list = byPlatform.get(entry.platform) ?? [];
    list.push(entry);
    byPlatform.set(entry.platform, list);
  }

  const series: ChartSeries[] = [...byPlatform.entries()].map(([platform, platformEntries]) => ({
    id: platform,
    label: platform,
    points: platformEntries
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
      .map((e) => ({ x: e.capturedBucket, y: e.views })),
  }));

  const mostRecent = entries.reduce((latest, e) => (e.capturedAt > latest ? e.capturedAt : latest), entries[0]!.capturedAt);

  return (
    <Card variant="object" title={translate('studioPerformance.title')}>
      {lookupForm}
      <MultiLineChart
        series={series}
        xLabel={translate('performance.xLabel')}
        snapshot={{ collectedAt: mostRecent, bucket: entries[0]!.capturedBucket }}
      />
    </Card>
  );
}

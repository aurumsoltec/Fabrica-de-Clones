import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { MultiLineChart, type ChartSeries } from '@vyra/ui/charts';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../lib/studio-scope';
import { readStudioClientScope } from '../../../lib/session';
import { CrossTenantPerformanceTable, type CrossTenantRow } from './cross-tenant-table';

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
  tenantId?: string;
}

/**
 * P22.10 — cross-tenant performance (§32.14, §12.4). `GET /studio/
 * performance` with no `tenantId` (ADR-0037) folds cross-tenant, adding
 * `tenantId` per row; a specific `tenantId` keeps the original single-
 * tenant trend chart (P19.02, snapshot-age/gap semantics unchanged, AC-3).
 * FF-16 — zero provider calls either way, unchanged from P15.16.
 */
export default async function StudioPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; cursor?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());
  const tenantOptions = await TenantOptions(cookieHdr);

  const filterForm = (
    <form method="get" className="vyra-content-filter-form">
      <TenantSelect options={tenantOptions} defaultValue={tenantId} />
      <button type="submit" className="vyra-button vyra-button-secondary">
        {translate('contentTracking.applyFilter')}
      </button>
    </form>
  );

  let entries: PerformanceEntry[] = [];
  let pageTenantIds: string[] | null = null;
  let nextCursor: string | null = null;
  let loadError: string | null = null;
  try {
    const query = new URLSearchParams();
    if (tenantId) query.set('tenantId', tenantId);
    else if (params.cursor) query.set('cursor', params.cursor);
    const result = await apiCall<{ data: PerformanceEntry[]; pageTenantIds: string[] | null; nextCursor: string | null }>(
      'GET', `/studio/performance?${query.toString()}`, { cookieHeader: cookieHdr },
    );
    entries = result.body.data;
    pageTenantIds = result.body.pageTenantIds;
    nextCursor = result.body.nextCursor;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('performance.loadErrorTitle')}>
        {filterForm}
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  // Cross-tenant: a table with one row per tenant *on this page* (AC-5's
  // cursor pagination — `pageTenantIds`, not the full `tenantOptions` list),
  // explicit zeros for any page tenant absent from `entries` (AC-4) — never
  // silently omitted.
  if (!tenantId) {
    const byTenant = new Map<string, PerformanceEntry[]>();
    for (const entry of entries) {
      const t = entry.tenantId ?? 'unknown';
      if (!byTenant.has(t)) byTenant.set(t, []);
      byTenant.get(t)!.push(entry);
    }
    const tenantLabel = (id: string) => tenantOptions.find((t) => t.value === id)?.label ?? id;
    const rows: CrossTenantRow[] = (pageTenantIds ?? []).map((id) => {
      const tenantEntries = byTenant.get(id) ?? [];
      return {
        tenantId: id,
        tenantLabel: tenantLabel(id),
        totalViews: tenantEntries.reduce((sum, e) => sum + (e.views ?? 0), 0),
        platformCount: new Set(tenantEntries.map((e) => e.platform)).size,
        lastCapturedAt: tenantEntries.length > 0
          ? tenantEntries.reduce((latest, e) => (e.capturedAt > latest ? e.capturedAt : latest), tenantEntries[0]!.capturedAt)
          : null,
      };
    });

    return (
      <Card variant="object" title={translate('studioPerformance.title')} eyebrow={translate('chart.indicative')}>
        {filterForm}
        <p className="vyra-type-body-sm">{translate('chart.indicativeExplanation')}</p>
        <CrossTenantPerformanceTable rows={rows} />
        {nextCursor && (
          <a href={`/studio/performance?${new URLSearchParams({ cursor: nextCursor }).toString()}`}>
            {translate('table.loadMore')}
          </a>
        )}
      </Card>
    );
  }

  if (entries.length === 0) {
    return (
      <Card variant="panel" title={translate('studioPerformance.title')}>
        {filterForm}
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
      {filterForm}
      <MultiLineChart
        series={series}
        xLabel={translate('performance.xLabel')}
        snapshot={{ collectedAt: mostRecent, bucket: entries[0]!.capturedBucket }}
      />
    </Card>
  );
}

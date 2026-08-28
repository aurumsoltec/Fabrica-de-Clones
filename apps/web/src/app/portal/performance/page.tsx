import { cookies } from 'next/headers';
import { Card, MultiLineChart, translate, type ChartSeries } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.10 — reads only `GET /performance` (snapshot-backed, FF-16: zero
 * provider calls). AC-2: the x-axis label is each entry's own
 * `capturedBucket` value, never a screen constant. AC-3: `views` is already
 * `number | null` on the wire — mapped straight into `SeriesPoint.y` with no
 * coercion, so an absent metric renders as a gap, never a zero (FR-PF03).
 * AC-4: the charting library is `@vyra/ui`'s `MultiLineChart` (Recharts via
 * shadcn Charts, ADR-0035) — the one sanctioned charting primitive, not a
 * direct Recharts import.
 */
interface PerformanceEntry {
  id: string;
  platform: string;
  capturedBucket: string;
  capturedAt: string;
  views: number | null;
}

export default async function PerformancePage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let entries: PerformanceEntry[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: PerformanceEntry[] }>('GET', '/performance', { cookieHeader: cookieHdr });
    entries = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('performance.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  if (entries.length === 0) {
    return (
      <Card variant="panel" title={translate('performance.title')}>
        <p className="vyra-type-body-md">{translate('performance.empty')}</p>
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
    <Card variant="object" title={translate('performance.title')}>
      <MultiLineChart
        series={series}
        xLabel={translate('performance.xLabel')}
        snapshot={{ collectedAt: mostRecent, bucket: entries[0]!.capturedBucket }}
      />
    </Card>
  );
}

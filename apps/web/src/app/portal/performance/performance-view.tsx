'use client';

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Grid, MetricCard, Table, Overlay, EmptyState, translate, formatRelative, type Column,
} from '@vyra/ui';
import { MultiLineChart, type ChartSeries } from '@vyra/ui/charts';
import { PLATFORM_LABEL_KEY, SOCIAL_PLATFORMS } from '../../../lib/social-platforms';
import {
  computeKpis, deltaPercent, splitByPeriod, PERIOD_DAYS,
  type PerformanceEntryRow, type PeriodDays,
} from '../../../lib/performance-shared';

/**
 * §29.1/§29.2/§31.11 `portal-performance`. AC-2: this component never calls
 * anything beyond the entries it was handed server-side — no fetch, no
 * "refresh" affordance exists anywhere (`FF-16`). AC-5: the per-channel
 * trend is the default view; a channel-agnostic sum, when shown, carries
 * `indicative`.
 */
function formatDelta(delta: number | null): string {
  if (delta === null) return translate('performance.deltaUnavailable');
  const sign = delta >= 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)}%`;
}

export function PerformanceView({ allEntries, snapshotAt }: { allEntries: readonly PerformanceEntryRow[]; snapshotAt: string | null }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [mobileChannel, setMobileChannel] = useState<string>(SOCIAL_PLATFORMS[0]);

  const period = (PERIOD_DAYS as readonly number[]).includes(Number(searchParams.get('period')))
    ? (Number(searchParams.get('period')) as PeriodDays)
    : 7;
  const platformFilter = searchParams.get('platform') ?? '';

  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    router.push(`/portal/performance?${params.toString()}`);
  };

  const filteredAll = platformFilter ? allEntries.filter((e) => e.platform === platformFilter) : allEntries;
  const { entries, previousEntries } = useMemo(() => splitByPeriod(filteredAll, period), [filteredAll, period]);

  if (entries.length === 0) {
    return (
      <EmptyState
        kind="filtered"
        title={translate('performance.filteredEmptyTitle')}
        body={translate('performance.filteredEmptyBody')}
        onClearFilters={() => router.push('/portal/performance')}
      />
    );
  }

  const kpis = computeKpis(entries);
  const previousKpis = computeKpis(previousEntries);
  const snapshot = snapshotAt ? { collectedAt: snapshotAt, bucket: entries[0]?.capturedBucket ?? 'daily' } : undefined;
  // AC-3 — every chart *and* KPI carries the collected-at stamp; MetricCard
  // has no dedicated slot, so the footnote is it.
  const kpiFootnote = snapshotAt ? translate('chart.collectedPrefix', undefined, { relative: formatRelative(snapshotAt) }) : undefined;

  const byPlatform = new Map<string, PerformanceEntryRow[]>();
  for (const e of entries) {
    const list = byPlatform.get(e.platform) ?? [];
    list.push(e);
    byPlatform.set(e.platform, list);
  }
  const platformsToShow = mobileChannel ? [mobileChannel] : [...byPlatform.keys()];
  const series: ChartSeries[] = platformsToShow
    .filter((p) => byPlatform.has(p))
    .map((platform) => ({
      id: platform,
      label: translate(PLATFORM_LABEL_KEY[platform as keyof typeof PLATFORM_LABEL_KEY] ?? 'channel.platformUnknown'),
      points: (byPlatform.get(platform) ?? [])
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
        .map((e) => ({ x: e.capturedBucket, y: e.views })),
    }));

  const byPublication = new Map<string, PerformanceEntryRow[]>();
  for (const e of entries) {
    const list = byPublication.get(e.publicationId) ?? [];
    list.push(e);
    byPublication.set(e.publicationId, list);
  }
  const rows = [...byPublication.entries()].map(([publicationId, rowEntries]) => ({
    publicationId,
    platform: rowEntries[0]!.platform,
    views: sumOf(rowEntries, 'views'),
    engagement: sumOf(rowEntries, 'engagement'),
  }));

  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'publicationId', header: translate('performance.columnPublication'), truncation: 'none', render: (r) => r.publicationId.slice(0, 8) },
    {
      key: 'platform',
      header: translate('contentRequest.channelLabel'),
      truncation: 'none',
      render: (r) => translate(PLATFORM_LABEL_KEY[r.platform as keyof typeof PLATFORM_LABEL_KEY] ?? 'channel.platformUnknown'),
    },
    { key: 'views', header: translate('performance.columnViews'), truncation: 'none', numeric: true, render: (r) => String(r.views) },
    { key: 'engagement', header: translate('performance.columnEngagement'), truncation: 'none', numeric: true, render: (r) => String(Math.round(r.engagement)) },
  ];

  const drawerEntries = openItem ? (byPublication.get(openItem) ?? []) : [];

  return (
    <div className="vyra-performance-view">
      <div className="vyra-performance-controls">
        <div role="group" aria-label={translate('performance.periodLabel')}>
          {PERIOD_DAYS.map((d) => (
            <button key={d} type="button" aria-pressed={period === d} onClick={() => setParam('period', String(d))}>
              {translate('performance.periodDays', undefined, { days: d })}
            </button>
          ))}
        </div>
        <div role="group" aria-label={translate('contentRequest.channelLabel')}>
          <button type="button" aria-pressed={!platformFilter} onClick={() => setParam('platform', '')}>
            {translate('contentTracking.filterAll')}
          </button>
          {SOCIAL_PLATFORMS.map((p) => (
            <button key={p} type="button" aria-pressed={platformFilter === p} onClick={() => setParam('platform', p)}>
              {translate(PLATFORM_LABEL_KEY[p])}
            </button>
          ))}
        </div>
      </div>

      <Grid className="vyra-performance-kpi-row">
        <MetricCard title={translate('performance.kpiPublished')} value={String(kpis.publishedItems)} delta={formatDelta(deltaPercent(kpis.publishedItems, previousKpis.publishedItems))} footnote={kpiFootnote} />
        <MetricCard title={translate('performance.kpiViews')} value={String(kpis.totalViews)} delta={formatDelta(deltaPercent(kpis.totalViews, previousKpis.totalViews))} footnote={kpiFootnote} />
        <MetricCard title={translate('performance.kpiEngagements')} value={String(Math.round(kpis.totalEngagements))} delta={formatDelta(deltaPercent(kpis.totalEngagements, previousKpis.totalEngagements))} footnote={kpiFootnote} />
        <MetricCard title={translate('performance.kpiEngagementRate')} value={`${(kpis.engagementRate * 100).toFixed(1)}%`} delta={formatDelta(deltaPercent(kpis.engagementRate, previousKpis.engagementRate))} footnote={kpiFootnote} />
      </Grid>

      {/* AC-7 — below md, one channel at a time via chips, not a five-line chart. */}
      <div className="vyra-performance-mobile-chips" data-mobile-only="true">
        {[...byPlatform.keys()].map((p) => (
          <button key={p} type="button" aria-pressed={mobileChannel === p} onClick={() => setMobileChannel(p)}>
            {translate(PLATFORM_LABEL_KEY[p as keyof typeof PLATFORM_LABEL_KEY] ?? 'channel.platformUnknown')}
          </button>
        ))}
      </div>

      {!platformFilter && byPlatform.size > 1 ? (
        <MultiLineChart series={series} xLabel={translate('performance.xLabel')} snapshot={snapshot} indicative={{ indicative: true, explanation: translate('chart.indicativeExplanation') }} />
      ) : (
        <MultiLineChart series={series} xLabel={translate('performance.xLabel')} snapshot={snapshot} />
      )}

      <Table
        caption={translate('performance.tableCaption')}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.publicationId}
        onOpenRow={(r) => setOpenItem(r.publicationId)}
      />

      <Overlay kind="dialog" open={openItem !== null} onClose={() => setOpenItem(null)} title={translate('performance.drawerTitle')}>
        <ul className="vyra-performance-drawer-list">
          {drawerEntries.map((e) => (
            <li key={e.id} className="vyra-type-body-sm">
              {e.capturedBucket} — {e.views ?? translate('chart.gap')} · {e.engagement ?? translate('chart.gap')}
            </li>
          ))}
        </ul>
      </Overlay>
    </div>
  );
}

function sumOf(rows: readonly PerformanceEntryRow[], key: 'views' | 'engagement'): number {
  return rows.reduce((sum, r) => sum + (r[key] ?? 0), 0);
}

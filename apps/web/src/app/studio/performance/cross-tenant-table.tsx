'use client';

import { useMemo } from 'react';
import { translate } from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';

export interface CrossTenantRow {
  tenantId: string;
  tenantLabel: string;
  totalViews: number;
  platformCount: number;
  lastCapturedAt: string | null;
}

/** P22.10 AC-4 — a client with no publications in the period renders with explicit zeros, never omitted, so it cannot be overlooked. */
export function CrossTenantPerformanceTable({ rows }: { rows: readonly CrossTenantRow[] }) {
  const columns: GridColumn<CrossTenantRow>[] = useMemo(() => [
    { id: 'tenant', header: translate('studioPerformance.columnClient'), truncation: 'truncate-end', recover: (r) => r.tenantLabel, render: (r) => r.tenantLabel, sortable: true },
    { id: 'views', header: translate('studioPerformance.columnViews'), truncation: 'none', numeric: true, render: (r) => String(r.totalViews), sortValue: (r) => r.totalViews, sortable: true },
    { id: 'platforms', header: translate('studioPerformance.columnPlatforms'), truncation: 'none', numeric: true, render: (r) => String(r.platformCount) },
    { id: 'last', header: translate('studioPerformance.columnLastCaptured'), truncation: 'none', render: (r) => (r.lastCapturedAt ? new Date(r.lastCapturedAt).toLocaleDateString('pt-BR') : '—') },
  ], []);

  return (
    <DataGrid
      caption={translate('studioPerformance.crossTenantCaption')}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.tenantId}
      status={rows.length === 0 ? 'empty' : 'ready'}
    />
  );
}

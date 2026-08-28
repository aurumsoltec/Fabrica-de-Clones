'use client';

import { useRouter } from 'next/navigation';
import { DataGrid, StatusChip, type GridColumn } from '@vyra/ui';
import { translate } from '@vyra/ui';

export interface ContentItemRow {
  id: string;
  state: string;
  campaignId: string | null;
  updatedAt: string;
}

/**
 * P15.08 AC-4 — the only label rendered for `state` is `StatusChip`'s, drawn
 * from the P18 `contentItem` vocabulary (the transition table's own
 * language), never a screen-local string.
 */
export function ContentItemsGrid({ rows, status }: { rows: readonly ContentItemRow[]; status: 'ready' | 'empty' }) {
  const router = useRouter();

  const columns: GridColumn<ContentItemRow>[] = [
    { id: 'id', header: translate('contentTracking.columnId'), truncation: 'none', identifier: true, render: (r) => r.id.slice(0, 8) },
    { id: 'state', header: translate('contentTracking.columnState'), truncation: 'none', render: (r) => <StatusChip vocabulary="contentItem" state={r.state} /> },
    { id: 'campaign', header: translate('contentTracking.columnCampaign'), truncation: 'none', render: (r) => r.campaignId?.slice(0, 8) ?? '—' },
    {
      id: 'updatedAt',
      header: translate('contentTracking.columnUpdated'),
      truncation: 'none',
      render: (r) => new Date(r.updatedAt).toLocaleDateString('pt-BR', { dateStyle: 'medium' }),
    },
  ];

  return (
    <DataGrid
      caption={translate('contentTracking.gridCaption')}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      status={status}
      onOpenRow={(row) => router.push(`/portal/content/${row.id}`)}
    />
  );
}

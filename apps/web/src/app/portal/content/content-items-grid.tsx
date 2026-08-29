'use client';

import { useRouter } from 'next/navigation';
import { StatusChip, Timestamp, translate } from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';
import type { ContentItemRow } from '../../../lib/content-items';

export type { ContentItemRow };

/**
 * §31.5 `L-collection` — the table view over the same dataset the board
 * renders (AC-1). AC-4 — the only label rendered for `state` is
 * `StatusChip`'s, drawn from the P18 `contentItem` vocabulary, never a
 * screen-local string.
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
      render: (r) => <Timestamp value={r.updatedAt} />,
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

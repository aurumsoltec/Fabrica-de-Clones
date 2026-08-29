'use client';

import { useMemo, useState } from 'react';
import { Overlay, Banner, StatusChip, translate, CONTENT_ITEM_STATE } from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';

export interface RequestRow {
  id: string;
  state: string;
  objective: string;
  channel: string;
  subject: string | null;
  campaignId: string | null;
  references: readonly string[];
  guidance: string | null;
  format: string | null;
  priority: string | null;
  desiredDate: string | null;
  createdAt: string;
}

/**
 * P22.09 AC-3 — the request grid and briefing drawer (§32.4), over the
 * `P19.03` `DataGrid` instead of the previous flat list. The
 * `CONTENT_ITEM_STATE.failed` row is the "briefing failed" case AC-3 names — T02/T03's own
 * exhausted-retry terminus, which the state-machine catalog gives no legal
 * manual recovery transition at all (`POST .../requeue` only ever dispatches
 * T11c, from the BLOCKED state only, and refuses a bare-failed item). The drawer
 * states that plainly rather than fabricating a retry control G-5 forbids.
 */
export function RequestsGrid({ rows }: { rows: readonly RequestRow[] }) {
  const [openRow, setOpenRow] = useState<RequestRow | null>(null);

  const columns: GridColumn<RequestRow>[] = useMemo(() => [
    { id: 'objective', header: translate('studioRequests.columnObjective'), truncation: 'truncate-end', recover: (r) => r.objective, render: (r) => r.objective, identifier: true },
    { id: 'channel', header: translate('studioRequests.columnChannel'), truncation: 'none', render: (r) => r.channel, sortable: true },
    { id: 'state', header: translate('studioRequests.columnState'), truncation: 'none', render: (r) => <StatusChip vocabulary="contentItem" state={r.state} /> },
    { id: 'priority', header: translate('studioRequests.columnPriority'), truncation: 'none', recover: (r) => r.priority ?? '—', render: (r) => r.priority ?? '—' },
    { id: 'desiredDate', header: translate('studioRequests.columnDesiredDate'), truncation: 'none', render: (r) => (r.desiredDate ? new Date(r.desiredDate).toLocaleDateString('pt-BR') : '—'), sortable: true },
    { id: 'createdAt', header: translate('studioRequests.columnCreatedAt'), truncation: 'none', render: (r) => new Date(r.createdAt).toLocaleDateString('pt-BR'), sortValue: (r) => r.createdAt, sortable: true },
  ], []);

  return (
    <>
      <DataGrid
        caption={translate('studioRequests.gridCaption')}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onOpenRow={setOpenRow}
        status={rows.length === 0 ? 'empty' : 'ready'}
      />
      {openRow && (
        <Overlay kind="drawer" open onClose={() => setOpenRow(null)} title={translate('studioRequests.briefingDrawerTitle')} size="md">
          {openRow.state === CONTENT_ITEM_STATE.failed && (
            <Banner scope="region" tone="error" message={translate('studioRequests.briefingFailedNoRetry')} />
          )}
          <p className="vyra-type-body-sm">{translate('studioRequests.columnObjective')}: {openRow.objective}</p>
          <p className="vyra-type-body-sm">{translate('studioRequests.columnChannel')}: {openRow.channel}</p>
          {openRow.subject && <p className="vyra-type-body-sm">{translate('studioRequests.subjectLabel')}: {openRow.subject}</p>}
          {openRow.format && <p className="vyra-type-body-sm">{translate('studioRequests.formatLabel')}: {openRow.format}</p>}
          {openRow.guidance && <p className="vyra-type-body-sm">{translate('studioRequests.guidanceLabel')}: {openRow.guidance}</p>}
          {openRow.references.length > 0 && (
            <ul className="vyra-request-references-list">
              {openRow.references.map((ref) => (
                <li key={ref} className="vyra-type-body-sm">{ref}</li>
              ))}
            </ul>
          )}
        </Overlay>
      )}
    </>
  );
}

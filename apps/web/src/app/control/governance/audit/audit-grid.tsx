'use client';

import { useMemo, useState } from 'react';
import {
  ActorChip, AuditActionCell, AuditDiffViewer, CorrelationIdChip, Overlay, TextInput,
  isSensitiveAuditAction, translate, type AuditRecordRow,
} from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';

/**
 * P23.09 AC-1/AC-2 — the audit explorer grid. `GET /control/audit` filters
 * only by `subjectType`/`actorId` server-side (`controlAuditQuerySchema`,
 * `api-contracts.md` §5) — action, tenant, correlation id and date range
 * filter client-side over the already-loaded page only, disclosed via
 * `controlAudit.serverFilterNote` rather than presented as a full search.
 * §22.1's `md` "read-only" commitment is satisfied trivially here: the
 * audit trail has no mutation affordance at any breakpoint (AC-1 — read-
 * only and append-only), so there is nothing to hide at `md`.
 */
export function AuditGrid({ entries }: { entries: readonly AuditRecordRow[] }) {
  const [actionFilter, setActionFilter] = useState('');
  const [tenantFilter, setTenantFilter] = useState('');
  const [correlationFilter, setCorrelationFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [openEntry, setOpenEntry] = useState<AuditRecordRow | null>(null);

  const filtered = useMemo(
    () =>
      entries.filter((e) => {
        if (actionFilter && !e.action.toLowerCase().includes(actionFilter.toLowerCase())) return false;
        if (tenantFilter && e.tenantId !== tenantFilter) return false;
        if (correlationFilter && e.correlationId !== correlationFilter) return false;
        if (dateFrom && e.occurredAt < dateFrom) return false;
        if (dateTo && e.occurredAt > dateTo) return false;
        return true;
      }),
    [entries, actionFilter, tenantFilter, correlationFilter, dateFrom, dateTo],
  );

  const columns: GridColumn<AuditRecordRow>[] = [
    { id: 'occurredAt', header: translate('controlAudit.occurredAtColumn'), truncation: 'none', render: (r) => new Date(r.occurredAt).toLocaleString('pt-BR') },
    { id: 'action', header: translate('controlAudit.actionLabel'), truncation: 'none', render: (r) => <AuditActionCell action={r.action} /> },
    { id: 'subject', header: translate('controlAudit.fieldColumn'), truncation: 'truncate-end', recover: (r) => `${r.subjectType}#${r.subjectId}`, render: (r) => `${r.subjectType}#${r.subjectId.slice(0, 8)}` },
    { id: 'actor', header: translate('controlAudit.actorColumn'), truncation: 'none', render: (r) => <ActorChip row={r} /> },
    { id: 'correlationId', header: translate('controlAudit.correlationIdLabel'), truncation: 'none', render: (r) => <CorrelationIdChip correlationId={r.correlationId} /> },
  ];

  return (
    <div>
      <p className="vyra-type-body-sm">{translate('controlAudit.serverFilterNote')}</p>
      <div className="vyra-audit-filter-row">
        <TextInput label={translate('controlAudit.actionLabel')} value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} />
        <TextInput label={translate('controlAudit.tenantFilterLabel')} value={tenantFilter} onChange={(e) => setTenantFilter(e.target.value)} />
        <TextInput label={translate('controlAudit.correlationIdLabel')} value={correlationFilter} onChange={(e) => setCorrelationFilter(e.target.value)} />
        <TextInput label={translate('controlAudit.dateFromLabel')} type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <TextInput label={translate('controlAudit.dateToLabel')} type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
      </div>

      <DataGrid
        caption={translate('controlAudit.gridCaption')}
        columns={columns}
        rows={filtered}
        rowKey={(r) => r.id}
        status={filtered.length === 0 ? 'filtered-empty' : 'ready'}
        onOpenRow={(row) => setOpenEntry(row)}
      />

      {openEntry && (
        <Overlay kind="drawer" open onClose={() => setOpenEntry(null)} title={openEntry.action}>
          <p className="vyra-type-body-sm" data-elevated={isSensitiveAuditAction(openEntry.action) || undefined}>
            {openEntry.subjectType}#{openEntry.subjectId}
          </p>
          <CorrelationIdChip correlationId={openEntry.correlationId} />
          <AuditDiffViewer
            before={(openEntry.metadata?.before as Record<string, unknown> | undefined) ?? null}
            after={(openEntry.metadata?.after as Record<string, unknown> | undefined) ?? null}
          />
        </Overlay>
      )}
    </div>
  );
}

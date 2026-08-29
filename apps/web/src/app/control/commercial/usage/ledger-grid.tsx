'use client';

import { useState } from 'react';
import {
  AdjustmentDialog, AppendOnlyNotice, Banner, Button, LedgerEntryTypeChip, Overlay,
  ReservationChain, runningBalances, translate, useShellBreakpoint, type LedgerEntryRow,
} from '@vyra/ui';
import { DataGrid, type GridColumn } from '@vyra/ui/grid';
import { reassertMfaAction, recordUsageAdjustmentAction } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * P23.06 — the ledger grid (§33.5). `md` renders read-only (§22.1's
 * "Control: md — read-only ledgers and audit"): `Record adjustment` is
 * hidden and a notice explains why, rather than silently vanishing.
 */
export function LedgerGrid({
  entries, entitlementSeconds, tenantId, cycleId, actorLabel,
}: {
  entries: readonly LedgerEntryRow[];
  entitlementSeconds: number | null;
  tenantId: string;
  cycleId: string;
  actorLabel: string;
}) {
  const breakpoint = useShellBreakpoint();
  const readOnly = breakpoint === 'md';
  const balances = runningBalances(entries, entitlementSeconds ?? 0);
  const [openChain, setOpenChain] = useState<string | null>(null);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const presentation = errorPresentation(error);

  const columns: GridColumn<LedgerEntryRow>[] = [
    {
      id: 'createdAt', header: translate('controlUsage.periodFilterLabel'), truncation: 'none',
      render: (r) => new Date(r.createdAt).toLocaleString('pt-BR'),
    },
    { id: 'entryType', header: translate('controlUsage.entryTypeColumn'), truncation: 'none', render: (r) => <LedgerEntryTypeChip entryType={r.entryType} /> },
    { id: 'seconds', header: translate('controlUsage.secondsLabel'), truncation: 'none', numeric: true, render: (r) => `${r.direction === 'debit' ? '-' : '+'}${r.seconds}s` },
    { id: 'reasonCode', header: translate('controlUsage.reasonLabel'), truncation: 'truncate-end', recover: (r) => r.reasonCode, render: (r) => r.reasonCode },
    { id: 'balance', header: translate('controlUsage.balanceColumn'), truncation: 'none', numeric: true, render: (r) => `${balances.get(r.id) ?? '—'}s` },
  ];

  const submitAdjustment = async (input: { seconds: number; direction: 'credit' | 'debit'; reasonCode: string }) => {
    const formData = new FormData();
    formData.set('tenantId', tenantId);
    formData.set('cycleId', cycleId);
    formData.set('seconds', String(input.seconds));
    formData.set('direction', input.direction);
    formData.set('reasonCode', input.reasonCode);
    const result = await recordUsageAdjustmentAction({ error: null }, formData);
    if (result.error) setError(result.error);
    else {
      setError(null);
      setDone(true);
    }
  };

  return (
    <div>
      <AppendOnlyNotice />
      {presentation && <Banner scope="page" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      {done && <Banner scope="page" tone="success" message={translate('controlUsage.recordAdjustment')} />}

      <DataGrid
        caption={translate('controlUsage.gridCaption')}
        columns={columns}
        rows={entries}
        rowKey={(r) => r.id}
        status={entries.length === 0 ? 'empty' : 'ready'}
        onOpenRow={(row) => (row.generationAttemptId ? setOpenChain(row.generationAttemptId) : undefined)}
      />

      {openChain && (
        <Overlay kind="drawer" open onClose={() => setOpenChain(null)} title={translate('controlUsage.chainLabel')}>
          <ReservationChain entries={entries} generationAttemptId={openChain} />
        </Overlay>
      )}

      {readOnly ? (
        <p className="vyra-type-body-sm" data-read-only-notice="true">{translate('controlUsage.mdReadOnlyNotice')}</p>
      ) : (
        <>
          <Button type="button" variant="secondary" onClick={() => setAdjustmentOpen(true)}>
            {translate('controlUsage.recordAdjustment')}
          </Button>
          <AdjustmentDialog
            open={adjustmentOpen}
            onClose={() => setAdjustmentOpen(false)}
            actorLabel={actorLabel}
            verifyCode={reassertMfaAction}
            onSubmit={submitAdjustment}
          />
        </>
      )}
    </div>
  );
}

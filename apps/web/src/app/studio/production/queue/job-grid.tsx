'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Overlay, Banner, translate } from '@vyra/ui';
import { DataGrid, type GridColumn, type BulkAction } from '@vyra/ui/grid';
import { useStudioDegraded } from '../../../../lib/studio-degraded-context';
import { requeueJobAction, retryJobIngestionAction } from '../../../actions/studio-actions';

/**
 * P22.05 — the job grid (§32.10 AC-2, AC-3, AC-4, AC-6). `legalActions` is
 * `GET /studio/generation-jobs`'s own, server-computed field (ADR-0037,
 * `legalActionsFor` in `studio-ops.controller.ts`) — the **only** source
 * this file ever reads to decide what a row or a bulk selection may do.
 *
 * `ACTION_REGISTRY` below is exhaustive over `StudioGenerationJobLegalAction`
 * (TypeScript's own exhaustiveness check on the `switch` fails the build if
 * a third legal action is ever added without a handler here) — there is no
 * third branch, and neither existing branch creates a `GenerationAttempt`.
 * That absence is AE3/FF-32's guarantee, not a convention this file could
 * quietly violate.
 */

export interface StudioGenerationJob {
  id: string;
  tenantId: string;
  state: string;
  blockedReasonCode: string | null;
  stateEnteredAt: string;
  legalActions: readonly ('retry_ingestion' | 'requeue')[];
}

type LegalAction = StudioGenerationJob['legalActions'][number];

function actionLabel(action: LegalAction): string {
  switch (action) {
    case 'retry_ingestion': return translate('jobGrid.actionRetryIngestion');
    case 'requeue': return translate('jobGrid.actionRequeue');
  }
}

async function runAction(action: LegalAction, tenantId: string, contentItemId: string): Promise<{ error: string | null }> {
  switch (action) {
    case 'retry_ingestion': return retryJobIngestionAction(tenantId, contentItemId);
    case 'requeue': return requeueJobAction(tenantId, contentItemId);
  }
}

function elapsedLabel(stateEnteredAt: string, now: () => Date = () => new Date()): string {
  const seconds = Math.max(0, Math.floor((now().getTime() - new Date(stateEnteredAt).getTime()) / 1000));
  if (seconds < 60) return translate('jobGrid.elapsedSeconds', undefined, { seconds });
  return translate('jobGrid.elapsedMinutes', undefined, { minutes: Math.floor(seconds / 60) });
}

function JobDrawer({ job, onClose, onRan }: { job: StudioGenerationJob; onClose: () => void; onRan: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<LegalAction | null>(null);

  async function handleRun(action: LegalAction) {
    setRunning(action);
    const result = await runAction(action, job.tenantId, job.id);
    setRunning(null);
    if (result.error) setError(result.error);
    else onRan();
  }

  return (
    <Overlay kind="drawer" open onClose={onClose} title={translate('jobGrid.drawerTitle', undefined, { id: job.id })} size="md">
      <p className="vyra-type-body-sm">{translate('jobGrid.stateLabel', undefined, { state: job.state })}</p>
      {job.blockedReasonCode && (
        <>
          <p className="vyra-type-body-sm">{translate('jobGrid.blockedReasonLabel', undefined, { reason: job.blockedReasonCode })}</p>
          {job.blockedReasonCode === 'ingestion_failed' && (
            <Banner scope="region" tone="warning" message={translate('jobGrid.ingestionFailedExplanation')} />
          )}
        </>
      )}
      {error && <Banner scope="region" tone="error" message={error} />}

      {job.legalActions.length === 0 ? (
        <p className="vyra-type-body-sm">{translate('jobGrid.noLegalActions')}</p>
      ) : (
        <ul className="vyra-job-drawer-actions">
          {job.legalActions.map((action) => (
            <li key={action}>
              <button type="button" className="vyra-button vyra-button-primary" disabled={running !== null} onClick={() => void handleRun(action)}>
                {running === action ? translate('jobGrid.running') : actionLabel(action)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Overlay>
  );
}

export interface JobGridProps {
  jobs: readonly StudioGenerationJob[];
}

export function JobGrid({ jobs }: JobGridProps) {
  const router = useRouter();
  const onRefresh = () => router.refresh();
  const degraded = useStudioDegraded();
  const [openJob, setOpenJob] = useState<StudioGenerationJob | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<{ action: LegalAction; rows: StudioGenerationJob[] } | null>(null);

  const columns: GridColumn<StudioGenerationJob>[] = useMemo(() => [
    { id: 'id', header: translate('jobGrid.columnId'), truncation: 'truncate-middle', identifier: true, recover: (r) => r.id, render: (r) => r.id },
    { id: 'tenantId', header: translate('jobGrid.columnTenant'), truncation: 'truncate-middle', recover: (r) => r.tenantId, render: (r) => r.tenantId, sortable: true },
    { id: 'state', header: translate('jobGrid.columnState'), truncation: 'none', render: (r) => r.state, sortable: true },
    { id: 'elapsed', header: translate('jobGrid.columnElapsed'), truncation: 'none', render: (r) => elapsedLabel(r.stateEnteredAt), sortValue: (r) => r.stateEnteredAt, sortable: true },
    { id: 'reason', header: translate('jobGrid.columnReason'), truncation: 'truncate-end', recover: (r) => r.blockedReasonCode ?? '—', render: (r) => r.blockedReasonCode ?? '—' },
  ], []);

  const bulkActions: BulkAction<StudioGenerationJob>[] = useMemo(() => [
    {
      id: 'retry_ingestion',
      label: actionLabel('retry_ingestion'),
      isValidForRow: (r) => r.legalActions.includes('retry_ingestion'),
      onRun: (rows) => setConfirming({ action: 'retry_ingestion', rows: [...rows] }),
    },
    {
      id: 'requeue',
      label: actionLabel('requeue'),
      isValidForRow: (r) => r.legalActions.includes('requeue'),
      onRun: (rows) => setConfirming({ action: 'requeue', rows: [...rows] }),
    },
  ], []);

  async function confirmBulk() {
    if (!confirming) return;
    for (const row of confirming.rows) await runAction(confirming.action, row.tenantId, row.id);
    setConfirming(null);
    setSelection(new Set());
    onRefresh();
  }

  return (
    <>
      {confirming && (
        <Banner
          scope="page"
          tone="warning"
          message={translate('jobGrid.bulkConfirmMessage', undefined, { count: confirming.rows.length, action: actionLabel(confirming.action) })}
          action={{ label: translate('jobGrid.bulkConfirmAction'), onAction: () => void confirmBulk() }}
          onDismiss={() => setConfirming(null)}
        />
      )}
      {degraded && <Banner scope="region" tone="neutral" message={translate('jobGrid.degradedNote')} />}
      <DataGrid
        caption={translate('jobGrid.caption')}
        columns={columns}
        rows={jobs}
        rowKey={(r) => r.id}
        // P22.11 AC-5 — `md`'s degraded/read-only tier drops multi-select and
        // bulk actions (multi-object interactions); a row can still be
        // opened for its own single-object actions via the drawer below.
        selection={degraded ? undefined : selection}
        onSelectionChange={degraded ? undefined : setSelection}
        bulkActions={degraded ? [] : bulkActions}
        onOpenRow={setOpenJob}
        status={jobs.length === 0 ? 'empty' : 'ready'}
      />
      {openJob && (
        <JobDrawer
          job={openJob}
          onClose={() => setOpenJob(null)}
          onRan={() => { setOpenJob(null); onRefresh(); }}
        />
      )}
    </>
  );
}

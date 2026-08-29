'use client';

import { useActionState, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Banner, translate, BLOCKED_REASON_TABLE } from '@vyra/ui';
import { approveScriptAction, rejectScriptAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { RequestRevisionDialog } from './request-revision-dialog';
import type { GenerationGuardReason } from '../../../../lib/generation-guard';

const INITIAL_STATE: FormActionState = { error: null };

interface ScriptRevision {
  id: string;
  versionNumber: number;
  status: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  createdAt: string;
}

interface ScriptDetail {
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  tenantScriptApprovalMode: 'MANUAL' | 'AUTO';
  revisions?: ScriptRevision[];
}

export interface RequestContext {
  objective: string;
  channel: string;
  format: string | null;
}

/**
 * §28.2 `L-workspace` — context rail (objective/channel/format — target
 * duration and brand rules are not exposed by any Portal-facing contract,
 * omitted rather than fabricated), canvas (the script, read-only, `body-lg`
 * `68ch`), inspector (real version history from `script.revisions` —
 * metadata only, no prior-version body text is exposed so "compare with
 * v(n-1)" shows the metadata delta, not a text diff), pinned decision bar
 * with exactly `Approve` / `Request revision`.
 *
 * AC-6 — idempotent double submission: `disabled` ties to `approvePending`
 * too, not only the guard, so the control is structurally unclickable
 * between first click and the terminal response.
 * AC-7 — `state_transition_not_allowed` refreshes to the true state rather
 * than rendering a generic error.
 */
export function ScriptApprovalSection({
  itemId,
  script,
  blockedReason,
  request,
}: {
  itemId: string;
  script: ScriptDetail | null;
  blockedReason: GenerationGuardReason | null;
  request?: RequestContext | null;
}) {
  const router = useRouter();
  const [approveKey] = useState(() => crypto.randomUUID());
  const [showRevisionDialog, setShowRevisionDialog] = useState(false);
  const [approveState, approveDispatch, approvePending] = useActionState(
    async () => approveScriptAction(itemId, approveKey),
    INITIAL_STATE,
  );

  const isConcurrentChange = approveState.error === 'state_transition_not_allowed';
  useEffect(() => {
    if (isConcurrentChange) router.refresh();
  }, [isConcurrentChange, router]);

  const approveError = errorPresentation(approveState.error);
  // §28.4/AC-4 — the screen never lets the user attempt an action the guard
  // will refuse: Approve is disabled *before* submission, not after a
  // failed one. AC-6 — also disabled for the duration of an in-flight
  // submit, not merely visually "loading".
  const approveBlocked = blockedReason !== null;
  const approveDisabledReason = blockedReason ? BLOCKED_REASON_TABLE[blockedReason].message : undefined;
  const revisions = script?.revisions ?? [];

  return (
    <div className="vyra-approval-workspace" data-layout="L-workspace">
      {request && (
        <aside className="vyra-approval-context-rail" aria-label={translate('approval.contextRailLabel')}>
          <p className="vyra-type-label-sm">{translate('contentRequest.objectiveLabel')}</p>
          <p className="vyra-type-body-sm">{request.objective}</p>
          <p className="vyra-type-label-sm">{translate('contentRequest.channelLabel')}</p>
          <p className="vyra-type-body-sm">{request.channel}</p>
          {request.format && (
            <>
              <p className="vyra-type-label-sm">{translate('contentRequest.formatLabel')}</p>
              <p className="vyra-type-body-sm">{request.format}</p>
            </>
          )}
        </aside>
      )}

      <Card variant="panel" title={translate('scriptApproval.title')}>
        {script ? (
          <>
            <p className="vyra-type-body-sm">
              {translate('scriptApproval.versionLabel', undefined, {
                version: script.versionNumber,
                wordCount: script.wordCount,
                duration: script.estimatedDurationSeconds,
              })}
            </p>
            <p className="vyra-type-body-lg vyra-script-body" data-measure="68ch">
              {script.body}
            </p>
            {script.tenantScriptApprovalMode === 'AUTO' && (
              <Banner scope="region" tone="neutral" message={translate('scriptApproval.autoPolicyNote')} />
            )}
          </>
        ) : (
          <Banner scope="region" tone="error" message={translate('scriptApproval.loadError')} />
        )}
      </Card>

      {revisions.length > 0 && (
        <aside className="vyra-approval-inspector" aria-label={translate('approval.inspectorLabel')}>
          <p className="vyra-type-label-sm">{translate('approval.versionHistoryLabel')}</p>
          <ul>
            {revisions.map((r) => (
              <li key={r.id} className="vyra-type-body-sm">
                {translate('approval.versionHistoryEntry', undefined, { version: r.versionNumber, words: r.wordCount, duration: r.estimatedDurationSeconds })}
              </li>
            ))}
          </ul>
        </aside>
      )}

      {isConcurrentChange && <Banner scope="page" tone="warning" message={translate('approval.concurrentChangeNotice')} />}
      {script && !isConcurrentChange && (
        <p className="vyra-type-body-sm vyra-approval-consequence">
          {translate('scriptApproval.consequence', undefined, { duration: script.estimatedDurationSeconds })}
        </p>
      )}
      {approveError && !isConcurrentChange && (
        <Banner scope="region" tone="error" message={`${approveError.message} ${approveError.nextAction}`} />
      )}

      {/* §28.2 — the pinned decision bar: exactly two controls. */}
      <div className="vyra-approval-decision-bar" data-sticky="bottom">
        <form action={approveDispatch}>
          <Button
            type="submit"
            loading={approvePending}
            disabled={approveBlocked || approvePending}
            disabledReason={approveDisabledReason}
          >
            {translate('scriptApproval.approve')}
          </Button>
        </form>
        <Button type="button" variant="secondary" onClick={() => setShowRevisionDialog((v) => !v)}>
          {translate('scriptApproval.reject')}
        </Button>
      </div>

      {showRevisionDialog && (
        <RequestRevisionDialog itemId={itemId} revisionCount={revisions.length} hasBudgetCap action={rejectScriptAction} />
      )}
    </div>
  );
}

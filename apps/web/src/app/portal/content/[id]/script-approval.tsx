'use client';

import { useActionState, useState } from 'react';
import { Button, TextArea, Banner, Card, translate, BLOCKED_REASON_TABLE } from '@vyra/ui';
import { approveScriptAction, rejectScriptAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import type { GenerationGuardReason } from '../../../../lib/generation-guard';

const INITIAL_STATE: FormActionState = { error: null };

interface ScriptDetail {
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  tenantScriptApprovalMode: 'MANUAL' | 'AUTO';
}

/**
 * P15.06/P21.09. AC-1 (script text) and AC-3 (AUTO-policy disclosure) are
 * real, sourced from `GET /content-items/{id}/script` (ADR-0036). AC-2/AC-4
 * (approve, reject-with-reason, `state_transition_not_allowed` rendering)
 * were already wired to the real T05/T06 routes.
 *
 * `GET /content-items/{id}/script` also returns a `provenance` object
 * (context snapshot id, retrieval trace id, prompt version id, resolved
 * model ref) — deliberately never read or rendered here. PD-01/NG3 forbid
 * any provider or model vocabulary in the Portal; that field exists for
 * Studio's script screen (`P22`), not this one.
 */
export function ScriptApprovalSection({
  itemId,
  script,
  blockedReason,
}: {
  itemId: string;
  script: ScriptDetail | null;
  blockedReason: GenerationGuardReason | null;
}) {
  const [approveKey] = useState(() => crypto.randomUUID());
  const [approveState, approveDispatch, approvePending] = useActionState(
    async () => approveScriptAction(itemId, approveKey),
    INITIAL_STATE,
  );
  const [rejectState, rejectAction, rejectPending] = useActionState(rejectScriptAction, INITIAL_STATE);
  const approveError = errorPresentation(approveState.error);
  const rejectError = errorPresentation(rejectState.error);
  // §28.4/AC-4 — the screen never lets the user attempt an action the guard
  // will refuse: Approve is disabled *before* submission, not after a failed one.
  const approveBlocked = blockedReason !== null;
  const approveDisabledReason = blockedReason ? BLOCKED_REASON_TABLE[blockedReason].message : undefined;

  return (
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
          <p className="vyra-type-body-md vyra-script-body">{script.body}</p>
          {script.tenantScriptApprovalMode === 'AUTO' && (
            <Banner scope="region" tone="neutral" message={translate('scriptApproval.autoPolicyNote')} />
          )}
        </>
      ) : (
        <Banner scope="region" tone="error" message={translate('scriptApproval.loadError')} />
      )}

      {script && (
        <p className="vyra-type-body-sm vyra-approval-consequence">
          {translate('scriptApproval.consequence', undefined, { duration: script.estimatedDurationSeconds })}
        </p>
      )}
      {approveError && <Banner scope="region" tone="error" message={`${approveError.message} ${approveError.nextAction}`} />}
      <form action={approveDispatch}>
        <Button type="submit" loading={approvePending} disabled={approveBlocked} disabledReason={approveDisabledReason}>
          {translate('scriptApproval.approve')}
        </Button>
      </form>

      {rejectError && <Banner scope="region" tone="error" message={`${rejectError.message} ${rejectError.nextAction}`} />}
      <form action={rejectAction}>
        <input type="hidden" name="itemId" value={itemId} />
        <TextArea name="reason" label={translate('scriptApproval.reasonLabel')} required />
        <Button type="submit" variant="destructive" loading={rejectPending}>
          {translate('scriptApproval.reject')}
        </Button>
      </form>
    </Card>
  );
}

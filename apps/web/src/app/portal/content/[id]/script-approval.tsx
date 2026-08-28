'use client';

import { useActionState, useState } from 'react';
import { Button, TextArea, Banner, Card, translate } from '@vyra/ui';
import { approveScriptAction, rejectScriptAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

interface ScriptDetail {
  versionNumber: number;
  body: string;
  wordCount: number;
  estimatedDurationSeconds: number;
  provenance: {
    contextSnapshotId: string;
    retrievalTraceId: string | null;
    promptVersionId: string | null;
    resolvedModelRef: string | null;
  } | null;
  tenantScriptApprovalMode: 'MANUAL' | 'AUTO';
}

/**
 * P15.06. AC-1 (script text + retrieval/prompt-version provenance) and AC-3
 * (AUTO-policy disclosure) are real, sourced from `GET /content-items/{id}/
 * script` (ADR-0036). AC-2/AC-4 (approve, reject-with-reason,
 * `state_transition_not_allowed` rendering) were already wired to the real
 * T05/T06 routes.
 */
export function ScriptApprovalSection({ itemId, script }: { itemId: string; script: ScriptDetail | null }) {
  const [approveKey] = useState(() => crypto.randomUUID());
  const [approveState, approveDispatch, approvePending] = useActionState(
    async () => approveScriptAction(itemId, approveKey),
    INITIAL_STATE,
  );
  const [rejectState, rejectAction, rejectPending] = useActionState(rejectScriptAction, INITIAL_STATE);
  const approveError = errorPresentation(approveState.error);
  const rejectError = errorPresentation(rejectState.error);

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
          {script.provenance && (
            <div>
              <p className="vyra-type-body-sm">
                {translate('scriptApproval.provenanceLabel', undefined, {
                  contextSnapshotId: script.provenance.contextSnapshotId,
                })}
              </p>
              {script.provenance.resolvedModelRef && (
                <p className="vyra-type-body-sm">
                  {translate('scriptApproval.provenanceModelLabel', undefined, {
                    model: script.provenance.resolvedModelRef,
                  })}
                </p>
              )}
            </div>
          )}
          {script.tenantScriptApprovalMode === 'AUTO' && (
            <Banner scope="region" tone="neutral" message={translate('scriptApproval.autoPolicyNote')} />
          )}
        </>
      ) : (
        <Banner scope="region" tone="error" message={translate('scriptApproval.loadError')} />
      )}

      {approveError && <Banner scope="region" tone="error" message={`${approveError.message} ${approveError.nextAction}`} />}
      <form action={approveDispatch}>
        <Button type="submit" loading={approvePending}>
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

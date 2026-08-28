'use client';

import { useActionState, useState } from 'react';
import { Button, TextArea, Banner, Card, translate } from '@vyra/ui';
import { approveScriptAction, rejectScriptAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * P15.06. AC-2/AC-4 (approve, reject-with-reason, `state_transition_not_allowed`
 * rendering) are real and wired to the real T05/T06 routes.
 *
 * AC-1 (the script text and retrieval/prompt-version trace) and AC-3 (the
 * tenant's AUTO/MANUAL approval policy) are **not built**: no endpoint
 * anywhere in `apps/api` returns script content, a retrieval trace, or a
 * tenant's approval-policy mode (`ContentItemView` carries only
 * `currentScriptId`, an id with nothing to read it by). This is disclosed
 * on-screen rather than silently omitted, so a reviewer is never left
 * assuming a blank screen means an empty script.
 */
export function ScriptApprovalSection({ itemId }: { itemId: string }) {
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
      <Banner scope="region" tone="warning" message={translate('scriptApproval.contentUnavailable')} />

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

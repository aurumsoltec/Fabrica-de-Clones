'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, TextInput, RadioGroup, TextArea, Banner, translate, type MediaAnnotation } from '@vyra/ui';
import { submitQaVerdictAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * P15.14 AC-2/AC-3 — mandatory human verdict, `findings` required on fail
 * (T14's precondition). No system-actor path exists here (AC-2's own
 * wording: "no system actor path exists from this screen").
 */
/**
 * P22.06 AC-2 — "there is no path — keyboard, bulk, default or timeout — by
 * which a verdict is produced automatically." `verdict` starts at `null`,
 * never a pre-selected radio value: an operator who never touches the
 * verdict control cannot submit one by simply reaching the submit button,
 * because the button itself stays disabled until an explicit choice exists.
 */
export function QaForm(
  {
    contentItemId, tenantId, marks = [], onSubmitted,
  }: { contentItemId?: string; tenantId?: string; marks?: readonly MediaAnnotation[]; onSubmitted?: () => void } = {},
) {
  const [state, formAction, pending] = useActionState(submitQaVerdictAction, INITIAL_STATE);
  const [verdict, setVerdict] = useState<'pass' | 'fail' | null>(null);
  const error = errorPresentation(state.error);
  const lastHandledState = useRef(state);
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;

  // Fires once per genuinely new action-state object (a real submission),
  // never on the initial render and never twice for the same result — a
  // verdict cannot be resubmitted once the item has already left `QA`.
  useEffect(() => {
    if (state === lastHandledState.current) return;
    lastHandledState.current = state;
    if (state.error === null) onSubmittedRef.current?.();
  }, [state]);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}

      {/* P22.06 AC-6 — arriving via the queue's own claim already names the item and tenant; typing them again would just invite a mismatch with the claim just taken. */}
      {contentItemId ? (
        <input type="hidden" name="contentItemId" value={contentItemId} />
      ) : (
        <TextInput name="contentItemId" label={translate('studioQa.itemIdLabel')} required />
      )}
      {tenantId ? (
        <input type="hidden" name="tenantId" value={tenantId} />
      ) : (
        <TextInput name="tenantId" label={translate('studioQa.tenantIdLabel')} required />
      )}
      <RadioGroup
        legend={translate('studioQa.verdictLabel')}
        name="verdict"
        value={verdict ?? ''}
        onChange={(v) => setVerdict(v as 'pass' | 'fail')}
        options={[
          { value: 'pass', label: translate('studioQa.verdictPass') },
          { value: 'fail', label: translate('studioQa.verdictFail') },
        ]}
      />
      {verdict === 'fail' && <TextArea name="reason" label={translate('studioQa.reasonLabel')} required />}
      {/* P22.06 AC-4/AC-5 — marks travel with the verdict either way (not only on fail): `submitQaVerdictAction` folds this into `qa_record.findings.marks`. */}
      {marks.length > 0 && (
        <input type="hidden" name="marks" value={JSON.stringify(marks.map((m) => ({ atSeconds: m.atSeconds, note: m.note })))} />
      )}

      <Button type="submit" loading={pending} disabled={verdict === null} disabledReason={verdict === null ? translate('studioQa.verdictRequiredReason') : undefined}>
        {translate('studioQa.submit')}
      </Button>
    </form>
  );
}

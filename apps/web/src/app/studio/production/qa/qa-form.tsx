'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, TextInput, RadioGroup, TextArea, Banner, Checkbox, translate } from '@vyra/ui';
import type { MediaAnnotation } from '@vyra/ui/player';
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

export interface QaChecklistItemRef {
  id: string;
  label: string;
  /**
   * P22.06 AC-3 — reserved for a future `AI_ASSISTED` pre-population source;
   * no such source is built (ADR-0033 refuses QA automation at MVP), so this
   * is always `undefined` today. When present, the item renders as a
   * suggestion, starts unconfirmed regardless, and still requires the
   * reviewer's own explicit confirm — never pre-selects, never widens the
   * form-level submit into a per-item bypass.
   */
  aiSuggested?: boolean;
}

export function QaForm(
  {
    contentItemId, tenantId, marks = [], checklistItems = [], onSubmitted,
  }: {
    contentItemId?: string;
    tenantId?: string;
    marks?: readonly MediaAnnotation[];
    checklistItems?: readonly QaChecklistItemRef[];
    onSubmitted?: () => void;
  } = {},
) {
  const [state, formAction, pending] = useActionState(submitQaVerdictAction, INITIAL_STATE);
  const [verdict, setVerdict] = useState<'pass' | 'fail' | null>(null);
  // P22.06 AC-3 — every item starts unconfirmed, suggestion or not.
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const error = errorPresentation(state.error);
  const lastHandledState = useRef(state);
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;
  const allChecklistConfirmed = checklistItems.every((item) => confirmed[item.id] === true);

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

      {/* P22.06 AC-3 — each configured item is its own checkbox, unchecked by
          default even when `aiSuggested`: confirming the form as a whole is
          never a substitute for confirming each item. */}
      {checklistItems.length > 0 && (
        <fieldset className="vyra-qa-checklist">
          <legend className="vyra-type-label-md">{translate('studioQa.checklistLegend')}</legend>
          {checklistItems.map((item) => (
            <div key={item.id} className="vyra-qa-checklist-row">
              <Checkbox
                label={item.label}
                checked={confirmed[item.id] === true}
                onChange={(event) => setConfirmed((prev) => ({ ...prev, [item.id]: event.target.checked }))}
              />
              {item.aiSuggested && (
                <span className="vyra-type-body-sm vyra-tone-info">{translate('studioQa.checklistAiSuggested')}</span>
              )}
            </div>
          ))}
          <input
            type="hidden"
            name="checklistAnswers"
            value={JSON.stringify(checklistItems.map((item) => ({ itemId: item.id, confirmed: confirmed[item.id] === true })))}
          />
        </fieldset>
      )}

      <Button
        type="submit"
        loading={pending}
        disabled={verdict === null || !allChecklistConfirmed}
        disabledReason={
          verdict === null
            ? translate('studioQa.verdictRequiredReason')
            : !allChecklistConfirmed
              ? translate('studioQa.checklistRequiredReason')
              : undefined
        }
      >
        {translate('studioQa.submit')}
      </Button>
    </form>
  );
}

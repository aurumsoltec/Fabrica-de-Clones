'use client';

import { useActionState, useState } from 'react';
import { Button, TextArea, Checkbox, Banner, translate } from '@vyra/ui';
import { REVISION_TAGS, REVISION_REASON_MIN_LENGTH, composeRevisionReason, MAX_SCRIPT_REVISIONS, type RevisionTag } from '../../../../lib/approval-config';
import { errorPresentation } from '../../../../lib/error-presentation';
import type { FormActionState } from '../../../actions/content-actions';

const INITIAL_STATE: FormActionState = { error: null };
const TAG_LABEL_KEY: Readonly<Record<RevisionTag, Parameters<typeof translate>[0]>> = {
  tone: 'approval.tagTone',
  accuracy: 'approval.tagAccuracy',
  length: 'approval.tagLength',
  compliance: 'approval.tagCompliance',
};

/**
 * §25.4/§28.2 — the reason field states its minimum length, optional
 * structured tags fold into that one string (`rejectRequestSchema` has no
 * separate tags field), and the revision budget is shown; at the last
 * permitted revision, states the next rejection moves the item to `BLOCKED`
 * **before** it happens (T07).
 */
export function RequestRevisionDialog({
  itemId,
  revisionCount,
  hasBudgetCap,
  action,
}: {
  itemId: string;
  revisionCount: number;
  hasBudgetCap: boolean;
  action: (prev: FormActionState, formData: FormData) => Promise<FormActionState>;
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);
  const [tags, setTags] = useState<RevisionTag[]>([]);
  const [reason, setReason] = useState('');
  const error = errorPresentation(state.error);
  const atLastRevision = hasBudgetCap && revisionCount >= MAX_SCRIPT_REVISIONS - 1;
  const composed = composeRevisionReason(tags, reason);

  const toggleTag = (tag: RevisionTag) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  return (
    <form action={formAction} className="vyra-request-revision-dialog">
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="reason" value={composed} />
      {error && <Banner scope="region" tone="error" message={`${error.message} ${error.nextAction}`} />}

      {hasBudgetCap && (
        <p className="vyra-type-body-sm">
          {translate('approval.revisionBudget', undefined, { used: revisionCount, max: MAX_SCRIPT_REVISIONS })}
        </p>
      )}
      {atLastRevision && <Banner scope="region" tone="warning" message={translate('approval.lastRevisionWarning')} />}

      <fieldset className="vyra-request-revision-tags">
        <legend className="vyra-type-label-md">{translate('approval.revisionTagsLegend')}</legend>
        {REVISION_TAGS.map((tag) => (
          <Checkbox key={tag} label={translate(TAG_LABEL_KEY[tag])} checked={tags.includes(tag)} onChange={() => toggleTag(tag)} />
        ))}
      </fieldset>

      <TextArea
        label={translate('approval.reasonLabel')}
        hint={translate('approval.reasonMinLength', undefined, { min: REVISION_REASON_MIN_LENGTH })}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        minLength={REVISION_REASON_MIN_LENGTH}
        required
      />

      <Button type="submit" variant="destructive" loading={pending} disabled={pending || reason.trim().length < REVISION_REASON_MIN_LENGTH}>
        {translate('approval.requestRevisionSubmit')}
      </Button>
    </form>
  );
}

'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, Banner, translate } from '@vyra/ui';
import { submitContentRequestAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * P15.05 — only `objective` and `channel` are required (FR-CR03, AC-1); every
 * other field offered is exactly `api-contracts.md` §3.1's optional set
 * (AC-4), no more. `idempotencyKey` is generated once when this component
 * mounts, not per submit attempt, so a double-click resubmission carries the
 * same value (AC-2).
 */
const INITIAL_STATE: FormActionState = { error: null };

export function ContentRequestForm() {
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [state, formAction, pending] = useActionState(submitContentRequestAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}

      <TextInput name="objective" label={translate('contentRequest.objectiveLabel')} required />
      <TextInput name="channel" label={translate('contentRequest.channelLabel')} required />
      <TextInput name="subject" label={translate('contentRequest.subjectLabel')} />
      <TextInput name="campaignId" label={translate('contentRequest.campaignLabel')} />
      <TextArea name="references" label={translate('contentRequest.referencesLabel')} hint={translate('contentRequest.referencesHint')} />
      <TextArea name="guidance" label={translate('contentRequest.guidanceLabel')} />
      <TextInput name="format" label={translate('contentRequest.formatLabel')} />
      <TextInput name="priority" label={translate('contentRequest.priorityLabel')} />
      <TextInput name="desiredDate" type="date" label={translate('contentRequest.desiredDateLabel')} />

      <Button type="submit" loading={pending}>
        {translate('contentRequest.submit')}
      </Button>
    </form>
  );
}

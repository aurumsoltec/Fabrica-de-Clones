'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { requeueContentItemAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `POST /studio/content-items/{id}/requeue` — ADR-0036, P15.13: dispatches to T11c when the item is BLOCKED/ingestion_failed. */
export function RequeueForm() {
  const [state, formAction, pending] = useActionState(requeueContentItemAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="contentItemId" label={translate('studioQueue.itemIdLabel')} required />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('studioQueue.requeueSubmit')}
      </Button>
    </form>
  );
}

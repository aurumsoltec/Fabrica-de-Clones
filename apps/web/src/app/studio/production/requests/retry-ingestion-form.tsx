'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { retryIngestionAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** T11c — retries asset copy only, never triggers a render (G-5). */
export function RetryIngestionForm() {
  const [state, formAction, pending] = useActionState(retryIngestionAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="contentItemId" label={translate('studioRequests.itemIdLabel')} required />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('studioRequests.retryIngestion')}
      </Button>
    </form>
  );
}

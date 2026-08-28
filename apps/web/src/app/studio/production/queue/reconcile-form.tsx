'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { reconcileAttemptAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `POST /studio/generation-attempts/{id}/reconcile` — ADR-0036, P15.13: polls the provider once; drives T12 on failure, never fabricates a duration on success. */
export function ReconcileForm() {
  const [state, formAction, pending] = useActionState(reconcileAttemptAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="attemptId" label={translate('studioQueue.attemptIdLabel')} required />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('studioQueue.reconcileSubmit')}
      </Button>
    </form>
  );
}

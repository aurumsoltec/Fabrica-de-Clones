'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { provisionTwinAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `POST /studio/digital-twins/{id}/provision` — the twin id is client-assigned in the path (a fresh id the operator generates for a new twin). */
export function ProvisionTwinForm() {
  const [state, formAction, pending] = useActionState(provisionTwinAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="twinId" label={translate('studioTwins.twinIdLabel')} required />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <TextInput name="consentId" label={translate('studioTwins.consentIdLabel')} required />
      <TextInput name="displayName" label={translate('studioTwins.displayNameLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('studioTwins.provision')}
      </Button>
    </form>
  );
}

'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { provisionTwinAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * `POST /studio/digital-twins/{id}/provision` — the twin id is
 * client-assigned in the path (a fresh id the operator generates for a new
 * twin). P22.09 AC-4 — `disabled`/`disabledReason` come from the tenant's
 * own consent state (the page's own `GET /studio/consents` read); FF-30's
 * real enforcement stays server-side regardless — this is the stated-reason
 * UI half, not a substitute for it.
 */
export function ProvisionTwinForm({ disabled = false, disabledReason }: { disabled?: boolean; disabledReason?: string } = {}) {
  const [state, formAction, pending] = useActionState(provisionTwinAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="twinId" label={translate('studioTwins.twinIdLabel')} required disabled={disabled} />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required disabled={disabled} />
      <TextInput name="consentId" label={translate('studioTwins.consentIdLabel')} required disabled={disabled} />
      <TextInput name="displayName" label={translate('studioTwins.displayNameLabel')} required disabled={disabled} />
      <Button type="submit" loading={pending} disabled={disabled} disabledReason={disabledReason}>
        {translate('studioTwins.provision')}
      </Button>
    </form>
  );
}

'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, Banner, translate } from '@vyra/ui';
import { revokeConsentAction, type RevokeConsentState } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: RevokeConsentState = { error: null, result: null };

function propagationLabel(state: 'pending' | 'succeeded' | 'failed' | null): string {
  if (state === null) return translate('controlSecurity.propagationNotBound');
  return translate(`controlSecurity.propagation.${state}` as const);
}

/**
 * ADR-0024 — revocation is irreversible; a typed confirmation (the consent
 * id itself) gates the submit button rather than a plain click, mirroring
 * the irreversible posture P15.11's portal-side revoke states for the same
 * action (this is its SUPER_ADMIN, cross-tenant Control counterpart).
 *
 * P22.09 AC-6 — once the call returns, this renders the per-target
 * propagation `RevocationService.revoke` already computed (consent itself,
 * bound twin, bound voice clone) rather than only a bare success banner.
 */
export function RevokeConsentForm() {
  const [state, formAction, pending] = useActionState(revokeConsentAction, INITIAL_STATE);
  const [consentId, setConsentId] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      {state.result && (
        <Banner
          scope="page"
          tone={state.result.propagationState === 'failed' ? 'error' : 'success'}
          message={translate('controlSecurity.revocationResult', undefined, {
            consent: propagationLabel(state.result.propagationState),
            twin: state.result.twin.bound ? propagationLabel(state.result.twin.propagationState) : translate('controlSecurity.notBound'),
            voice: state.result.voice.bound ? propagationLabel(state.result.voice.propagationState) : translate('controlSecurity.notBound'),
          })}
        />
      )}
      <Banner scope="region" tone="warning" message={translate('controlSecurity.irreversibleWarning')} />
      <TextInput
        name="consentId"
        label={translate('controlSecurity.consentIdLabel')}
        value={consentId}
        onChange={(e) => setConsentId(e.target.value)}
        required
      />
      <TextInput name="tenantId" label={translate('controlSecurity.tenantIdLabel')} required />
      <TextArea name="reason" label={translate('controlSecurity.reasonLabel')} required />
      <TextInput
        label={translate('controlSecurity.typeToConfirmLabel')}
        value={confirmation}
        onChange={(e) => setConfirmation(e.target.value)}
      />
      <Button type="submit" variant="destructive" loading={pending} disabled={confirmation !== consentId || !consentId}>
        {translate('controlSecurity.revokeConsent')}
      </Button>
    </form>
  );
}

'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, Banner, translate } from '@vyra/ui';
import { revokeOwnConsentAction, type FormActionState } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * P15.11 AC-5 — `POST /consents/{id}/revoke`, identity-owner-only (checked
 * server-side, not by this form). ADR-0024 — irreversible; a typed
 * confirmation (the consent id itself) gates the submit button, same
 * pattern as `control/governance/security/revoke-consent-form.tsx`'s
 * SUPER_ADMIN, cross-tenant counterpart.
 */
export function RevokeOwnConsentForm() {
  const [state, formAction, pending] = useActionState(revokeOwnConsentAction, INITIAL_STATE);
  const [consentId, setConsentId] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <Banner scope="region" tone="warning" message={translate('consent.irreversibleWarning')} />
      <TextInput
        name="consentId"
        label={translate('consent.consentIdLabel')}
        value={consentId}
        onChange={(e) => setConsentId(e.target.value)}
        required
      />
      <TextArea name="reason" label={translate('consent.reasonLabel')} required />
      <TextInput
        label={translate('consent.typeToConfirmLabel')}
        value={confirmation}
        onChange={(e) => setConfirmation(e.target.value)}
      />
      <Button type="submit" variant="destructive" loading={pending} disabled={confirmation !== consentId || !consentId}>
        {translate('consent.revoke')}
      </Button>
    </form>
  );
}

'use client';

import { useState } from 'react';
import { Banner, TextArea, TextInput, translate } from '@vyra/ui';
import { revokeConsentAction } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';
import { ControlSensitiveAction } from '../../../../components/control-sensitive-action';

/**
 * ADR-0024 — revocation is irreversible. Two independent gates, both real:
 * a typed confirmation (the consent id itself, P18.09's pattern) enables
 * the control, and `consent_revoke` is one of the three backend-declared
 * `requireMfa: true` routes (`packages/ui`'s `SENSITIVE_ACTIONS`) — so the
 * actual submit is `ControlSensitiveAction`, never a bare destructive
 * button.
 */
export function RevokeConsentForm({ actorLabel }: { actorLabel: string }) {
  const [consentId, setConsentId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const presentation = errorPresentation(error);

  const submit = async () => {
    const formData = new FormData();
    formData.set('consentId', consentId);
    formData.set('tenantId', tenantId);
    formData.set('reason', reason);
    const result = await revokeConsentAction({ error: null }, formData);
    if (result.error) setError(result.error);
    else {
      setError(null);
      setDone(true);
    }
  };

  const canConfirm = confirmation === consentId && consentId !== '' && tenantId !== '' && reason !== '';

  return (
    <div>
      {presentation && <Banner scope="page" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      {done && <Banner scope="page" tone="success" message={translate('controlSecurity.revokeConsent')} />}
      <Banner scope="region" tone="warning" message={translate('controlSecurity.irreversibleWarning')} />
      <TextInput label={translate('controlSecurity.consentIdLabel')} value={consentId} onChange={(e) => setConsentId(e.target.value)} required />
      <TextInput label={translate('controlSecurity.tenantIdLabel')} value={tenantId} onChange={(e) => setTenantId(e.target.value)} required />
      <TextArea label={translate('controlSecurity.reasonLabel')} value={reason} onChange={(e) => setReason(e.target.value)} required />
      <TextInput
        label={translate('controlSecurity.typeToConfirmLabel')}
        value={confirmation}
        onChange={(e) => setConfirmation(e.target.value)}
      />
      <ControlSensitiveAction
        action="consent_revoke"
        actorLabel={actorLabel}
        label={translate('controlSecurity.revokeConsent')}
        disabled={!canConfirm}
        onConfirmed={submit}
      />
    </div>
  );
}

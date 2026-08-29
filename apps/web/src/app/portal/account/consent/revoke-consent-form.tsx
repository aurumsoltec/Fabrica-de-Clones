'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { DestructiveConfirm, TextArea, Banner, translate } from '@vyra/ui';
import { revokeOwnConsentAction } from '../../../actions/content-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

/**
 * P15.11 AC-5 / P21.10 AC-7 — `POST /consents/{id}/revoke`, identity-owner-
 * only (checked server-side). ADR-0024 — irreversible: typed confirmation
 * of the consent id (`DestructiveConfirm`, §13.5/P18.09), an explicit
 * statement that generation stops immediately and in-flight items move to
 * `BLOCKED` (T22, G-1), and no undo affordance because there is none.
 */
export function RevokeOwnConsentForm({ consentId }: { consentId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const presentation = errorPresentation(error);

  const confirm = () => {
    if (!reason.trim()) {
      setError('validation_failed');
      return;
    }
    startTransition(async () => {
      const formData = new FormData();
      formData.set('consentId', consentId);
      formData.set('reason', reason);
      const result = await revokeOwnConsentAction({ error: null }, formData);
      if (result.error) setError(result.error);
      else router.refresh();
    });
  };

  return (
    <div>
      {presentation && <Banner scope="region" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      <TextArea label={translate('consent.reasonLabel')} value={reason} onChange={(e) => setReason(e.target.value)} required />
      <DestructiveConfirm
        objectName={consentId}
        consequence={translate('consent.revocationConsequence')}
        confirmLabel={pending ? translate('common.loading') : translate('consent.revoke')}
        onConfirm={confirm}
      />
    </div>
  );
}

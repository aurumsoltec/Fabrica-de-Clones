'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, RadioGroup, Banner, translate } from '@vyra/ui';
import { verifyStartVoiceCloneAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * `POST /studio/voice-clones/{id}/verify-start` — the voice clone id is
 * client-assigned in the path, same as a twin's. P22.09 AC-4 —
 * `disabled`/`disabledReason` mirror `ProvisionTwinForm`'s own consent gate.
 */
export function VerifyStartVoiceCloneForm({ disabled = false, disabledReason }: { disabled?: boolean; disabledReason?: string } = {}) {
  const [state, formAction, pending] = useActionState(verifyStartVoiceCloneAction, INITIAL_STATE);
  const [kind, setKind] = useState<'INSTANT' | 'PROFESSIONAL'>('INSTANT');
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="voiceCloneId" label={translate('studioVoices.voiceCloneIdLabel')} required disabled={disabled} />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required disabled={disabled} />
      <TextInput name="consentId" label={translate('studioTwins.consentIdLabel')} required disabled={disabled} />
      <RadioGroup
        legend={translate('studioVoices.kindLabel')}
        name="kind"
        value={kind}
        onChange={(v) => setKind(v as 'INSTANT' | 'PROFESSIONAL')}
        options={[
          { value: 'INSTANT', label: translate('studioVoices.kindInstant') },
          { value: 'PROFESSIONAL', label: translate('studioVoices.kindProfessional') },
        ]}
      />
      <TextInput name="displayName" label={translate('studioTwins.displayNameLabel')} required disabled={disabled} />
      <TextArea name="sampleAssetRefs" label={translate('studioVoices.samplesLabel')} required disabled={disabled} />
      <Button type="submit" loading={pending} disabled={disabled} disabledReason={disabledReason}>
        {translate('studioVoices.verifyStart')}
      </Button>
    </form>
  );
}

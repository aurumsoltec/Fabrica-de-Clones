'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, TextArea, RadioGroup, Banner, translate } from '@vyra/ui';
import { verifyStartVoiceCloneAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** `POST /studio/voice-clones/{id}/verify-start` — the voice clone id is client-assigned in the path, same as a twin's. */
export function VerifyStartVoiceCloneForm() {
  const [state, formAction, pending] = useActionState(verifyStartVoiceCloneAction, INITIAL_STATE);
  const [kind, setKind] = useState<'INSTANT' | 'PROFESSIONAL'>('INSTANT');
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="voiceCloneId" label={translate('studioVoices.voiceCloneIdLabel')} required />
      <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} required />
      <TextInput name="consentId" label={translate('studioTwins.consentIdLabel')} required />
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
      <TextInput name="displayName" label={translate('studioTwins.displayNameLabel')} required />
      <TextArea name="sampleAssetRefs" label={translate('studioVoices.samplesLabel')} required />
      <Button type="submit" loading={pending}>
        {translate('studioVoices.verifyStart')}
      </Button>
    </form>
  );
}

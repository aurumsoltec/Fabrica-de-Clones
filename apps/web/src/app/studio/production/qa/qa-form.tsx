'use client';

import { useActionState, useState } from 'react';
import { Button, TextInput, RadioGroup, TextArea, Banner, translate } from '@vyra/ui';
import { submitQaVerdictAction, type FormActionState } from '../../../actions/studio-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * P15.14 AC-2/AC-3 — mandatory human verdict, `findings` required on fail
 * (T14's precondition). No system-actor path exists here (AC-2's own
 * wording: "no system actor path exists from this screen").
 */
export function QaForm() {
  const [state, formAction, pending] = useActionState(submitQaVerdictAction, INITIAL_STATE);
  const [verdict, setVerdict] = useState<'pass' | 'fail'>('pass');
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}

      <TextInput name="contentItemId" label={translate('studioQa.itemIdLabel')} required />
      <TextInput name="tenantId" label={translate('studioQa.tenantIdLabel')} required />
      <RadioGroup
        legend={translate('studioQa.verdictLabel')}
        name="verdict"
        value={verdict}
        onChange={(v) => setVerdict(v as 'pass' | 'fail')}
        options={[
          { value: 'pass', label: translate('studioQa.verdictPass') },
          { value: 'fail', label: translate('studioQa.verdictFail') },
        ]}
      />
      {verdict === 'fail' && <TextArea name="reason" label={translate('studioQa.reasonLabel')} required />}

      <Button type="submit" loading={pending}>
        {translate('studioQa.submit')}
      </Button>
    </form>
  );
}

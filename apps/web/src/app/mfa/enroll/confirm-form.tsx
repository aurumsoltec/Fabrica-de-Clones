'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { mfaConfirmAction, type FormActionState } from '../../actions/session-actions';
import { errorPresentation } from '../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

export function MfaConfirmForm() {
  const [state, formAction, pending] = useActionState(mfaConfirmAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput
        name="code"
        label={translate('auth.mfaCodeLabel')}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6,8}"
        required
      />
      <Button type="submit" loading={pending}>
        {translate('auth.mfaConfirm')}
      </Button>
    </form>
  );
}

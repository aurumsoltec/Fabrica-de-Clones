'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { mfaChallengeAction, type FormActionState } from '../../actions/session-actions';
import { errorPresentation } from '../../../lib/error-presentation';

/** MFA challenge (P15.03, P3.03) — a session that already enrolled, verifying this device/step. */
/** P15.22/FF-17 — mirrors `middleware.ts`'s `MFA_BOOTSTRAP_PATHS`. */
export const routeGuard = { access: 'authenticated' };

const INITIAL_STATE: FormActionState = { error: null };

export default function MfaChallengePage() {
  const [state, formAction, pending] = useActionState(mfaChallengeAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <main className="vyra-auth-screen">
      <h1 className="vyra-type-heading-xl">{translate('auth.mfaChallengeTitle')}</h1>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <form action={formAction}>
        <TextInput
          name="code"
          label={translate('auth.mfaAuthenticatorCodeLabel')}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6,8}"
          required
        />
        <Button type="submit" loading={pending}>
          {translate('auth.mfaConfirm')}
        </Button>
      </form>
    </main>
  );
}

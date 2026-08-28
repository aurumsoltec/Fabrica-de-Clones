'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { loginAction, type FormActionState } from '../actions/session-actions';
import { errorPresentation } from '../../lib/error-presentation';

/**
 * Login (P15.03). No password check happens here — `loginAction` is a thin
 * relay to `POST /api/v1/auth/login`; every error rendered is the API's own
 * stable RFC 9457 code (api-contracts.md §2), never a client-guessed message,
 * and login never distinguishes "unknown account" from "wrong password"
 * (`loginResponseSchema`'s comment: "never a distinct error code").
 */
/** P15.22/FF-17 — mirrors `middleware.ts`'s `PUBLIC_PATHS`. */
export const routeGuard = { access: 'public' };

const INITIAL_STATE: FormActionState = { error: null };

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(loginAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <main className="vyra-auth-screen">
      <h1 className="vyra-type-heading-xl">{translate('auth.loginTitle')}</h1>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <form action={formAction}>
        <TextInput name="email" type="email" label={translate('auth.emailLabel')} autoComplete="username" required />
        <TextInput
          name="password"
          type="password"
          label={translate('auth.passwordLabel')}
          autoComplete="current-password"
          required
        />
        <Button type="submit" loading={pending}>
          {translate('auth.submit')}
        </Button>
      </form>
    </main>
  );
}

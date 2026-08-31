'use client';

import { useActionState, useId, useState } from 'react';
import { AUTH_ICONS, Icon, VyraLockup, translate } from '@vyra/ui';
import { loginAction, type FormActionState } from '../actions/session-actions';
import { errorPresentation } from '../../lib/error-presentation';

/**
 * §31.1's login card.
 *
 * The authentication path is unchanged from P15.03: `loginAction` is still the
 * same thin relay to `POST /api/v1/auth/login`, no password check happens
 * here, and every error rendered is still the API's own stable RFC 9457 code
 * through `errorPresentation` — never a client-guessed message, and never one
 * that distinguishes "unknown account" from "wrong password". This file
 * changes how that is *presented*, and nothing about what it does.
 *
 * The fields are composed here rather than through `TextInput` because §31.1
 * puts a leading glyph inside the control and a reveal toggle at its trailing
 * edge, neither of which `TextInput` expresses — and inventing two props on a
 * product-wide primitive to serve one pre-auth screen would be the wrong
 * trade. The a11y contract `TextInput` provides is reproduced explicitly: a
 * real `<label for>`, and `aria-describedby` pointing at the live error.
 *
 * There is deliberately no "remember me" and no "forgot password": neither has
 * a backing flow in `apps/api` today, and a control that cannot do what it
 * says is worse than an absent one. Both are in the approved reference and
 * both are noted as known differences.
 */
const INITIAL_STATE: FormActionState = { error: null };

export function LoginPanel() {
  const [state, formAction, pending] = useActionState(loginAction, INITIAL_STATE);
  const [revealed, setRevealed] = useState(false);
  const errorId = useId();
  const emailId = useId();
  const passwordId = useId();
  const error = errorPresentation(state.error);

  return (
    <section className="vyra-auth-panel-col">
      <div className="vyra-auth-panel">
        <VyraLockup />
        <span className="vyra-auth-panel-rule" aria-hidden />

        <h1 className="vyra-auth-title">{translate('auth.loginTitle')}</h1>
        <p className="vyra-auth-panel-sub">{translate('auth.loginSubtitle')}</p>

        {error && (
          <div className="vyra-auth-error" role="alert" id={errorId}>
            <span>
              {error.message} {error.nextAction}
            </span>
          </div>
        )}

        <form className="vyra-auth-form" action={formAction} noValidate>
          <div className="vyra-auth-field">
            <label className="vyra-auth-label" htmlFor={emailId}>
              {translate('auth.emailLabel')}
            </label>
            <span className="vyra-auth-control">
              <span className="vyra-auth-control-icon">
                <Icon glyph={AUTH_ICONS.email!} size={20} />
              </span>
              <input
                id={emailId}
                className="vyra-auth-input"
                name="email"
                type="email"
                autoComplete="username"
                placeholder={translate('auth.emailPlaceholder')}
                required
                aria-describedby={error ? errorId : undefined}
              />
            </span>
          </div>

          <div className="vyra-auth-field">
            <label className="vyra-auth-label" htmlFor={passwordId}>
              {translate('auth.passwordLabel')}
            </label>
            <span className="vyra-auth-control">
              <span className="vyra-auth-control-icon">
                <Icon glyph={AUTH_ICONS.password!} size={20} />
              </span>
              <input
                id={passwordId}
                className="vyra-auth-input"
                data-reveal="true"
                name="password"
                type={revealed ? 'text' : 'password'}
                autoComplete="current-password"
                required
                aria-describedby={error ? errorId : undefined}
              />
              <button
                type="button"
                className="vyra-auth-reveal"
                onClick={() => setRevealed((on) => !on)}
                aria-pressed={revealed}
                aria-controls={passwordId}
                aria-label={translate(revealed ? 'auth.concealPassword' : 'auth.revealPassword')}
              >
                <Icon glyph={(revealed ? AUTH_ICONS.conceal : AUTH_ICONS.reveal)!} size={20} />
              </button>
            </span>
          </div>

          <button type="submit" className="vyra-auth-cta" aria-busy={pending || undefined}>
            {translate('auth.submit')}
            <span className="vyra-auth-cta-arrow" aria-hidden>
              <Icon glyph={AUTH_ICONS.submit!} size={20} />
            </span>
          </button>
        </form>

        <div className="vyra-auth-security">
          <span className="vyra-auth-security-rule" aria-hidden>
            <Icon glyph={AUTH_ICONS.secure!} size={20} />
          </span>
          <p className="vyra-auth-security-title">{translate('auth.securityTitle')}</p>
          <p className="vyra-auth-security-body">
            {translate('auth.securityBodyLead')}{' '}
            <span className="vyra-auth-security-emphasis">{translate('auth.securityBodyEmphasis')}</span>.
          </p>
        </div>
      </div>
    </section>
  );
}

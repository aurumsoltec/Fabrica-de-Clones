import { AuthBrandStory } from './auth-brand-story';
import { LoginPanel } from './login-panel';

/**
 * Login (P15.03, recomposed to §31.1).
 *
 * No password check happens here — `loginAction` is a thin relay to
 * `POST /api/v1/auth/login`; every error rendered is the API's own stable
 * RFC 9457 code (api-contracts.md §2), never a client-guessed message, and
 * login never distinguishes "unknown account" from "wrong password"
 * (`loginResponseSchema`'s comment: "never a distinct error code").
 *
 * The route is now a server component: only `LoginPanel` needs state, so only
 * `LoginPanel` is `'use client'`. The brand story and its product preview —
 * the bulk of the markup — ship as HTML.
 *
 * Fixed dark, independent of the theme cookie `layout.tsx` resolves: the
 * pre-auth screens render before there is a session to have chosen a theme,
 * and every rule under `.vyra-auth-root` reads the `--vyra-auth-*` layer,
 * which §4.6's light remap does not touch (tokens/auth.ts).
 */
/** P15.22/FF-17 — mirrors `middleware.ts`'s `PUBLIC_PATHS`. */
export const routeGuard = { access: 'public' };

export default function LoginPage() {
  return (
    <main className="vyra-auth-root" data-theme="dark">
      <AuthBrandStory />
      <LoginPanel />
    </main>
  );
}

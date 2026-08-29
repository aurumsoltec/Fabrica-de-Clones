'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiCall, ApiError, type RelayCookie } from '../../lib/api';
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, STUDIO_SCOPE_COOKIE_NAME, THEME_COOKIE_NAME } from '../../lib/session';

/**
 * Server actions backing P15.03's login/MFA/session screens. Every one is a
 * thin, cookie-relaying call to the real `apps/api` — no password check, no
 * TOTP verification and no session decision is made in `apps/web` (ADR-0003;
 * security-architecture.md: the web tier never trusts, or performs, its own
 * auth).
 */

async function incomingCookieHeader(): Promise<string> {
  const jar = await cookies();
  return jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

async function incomingCsrfToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CSRF_COOKIE_NAME)?.value ?? null;
}

async function replay(setCookies: readonly RelayCookie[]): Promise<void> {
  const jar = await cookies();
  for (const c of setCookies) {
    jar.set(c.name, c.value, {
      httpOnly: c.httpOnly,
      secure: c.secure,
      sameSite: c.sameSite,
      path: c.path,
      maxAge: c.maxAge,
    });
  }
}

export interface FormActionState {
  error: string | null;
}

/** P15.03 AC — login itself needs no CSRF token (no pre-existing session to forge). */
export async function loginAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');

  let result;
  try {
    result = await apiCall<{ status: 'authenticated' | 'mfa_challenge_required' | 'mfa_enrollment_required' }>(
      'POST',
      '/auth/login',
      { body: { email, password }, cookieHeader: null },
    );
  } catch (err) {
    // api-contracts.md — login never distinguishes "no such user" from "wrong
    // password" (no existence disclosure); the stable code alone renders.
    if (err instanceof ApiError) return { error: err.problem.code };
    return { error: 'internal_error' };
  }

  await replay(result.setCookies);

  if (result.body.status === 'authenticated') redirect('/');
  if (result.body.status === 'mfa_challenge_required') redirect('/mfa/challenge');
  redirect('/mfa/enroll');
}

export async function mfaEnrollAction(): Promise<{ secret: string; otpauthUri: string } | { error: string }> {
  try {
    const result = await apiCall<{ secret: string; otpauthUri: string }>('POST', '/auth/mfa/enroll', {
      cookieHeader: await incomingCookieHeader(),
      csrfToken: await incomingCsrfToken(),
    });
    return result.body;
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

export async function mfaConfirmAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const code = String(formData.get('code') ?? '');
  try {
    await apiCall('POST', '/auth/mfa/confirm', {
      body: { code },
      cookieHeader: await incomingCookieHeader(),
      csrfToken: await incomingCsrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  redirect('/');
}

export async function mfaChallengeAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const code = String(formData.get('code') ?? '');
  try {
    await apiCall('POST', '/auth/mfa/challenge', {
      body: { code },
      cookieHeader: await incomingCookieHeader(),
      csrfToken: await incomingCsrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  redirect('/');
}

export async function signOutAction(): Promise<void> {
  try {
    await apiCall('POST', '/auth/logout', {
      cookieHeader: await incomingCookieHeader(),
      csrfToken: await incomingCsrfToken(),
    });
  } catch {
    // Logout is best-effort against the API; the local cookies are cleared
    // either way so the browser is signed out even if the API call failed.
  }
  const jar = await cookies();
  jar.delete(SESSION_COOKIE_NAME);
  jar.delete(CSRF_COOKIE_NAME);
  redirect('/login');
}

/** PX §4.6's "explicit user choice" step (P15.01 AC-2) — see `THEME_COOKIE_NAME`'s comment. */
export async function setThemeAction(theme: 'dark' | 'light' | 'system'): Promise<void> {
  const jar = await cookies();
  if (theme === 'system') {
    jar.delete(THEME_COOKIE_NAME);
  } else {
    jar.set(THEME_COOKIE_NAME, theme, { httpOnly: false, secure: true, sameSite: 'lax', path: '/', maxAge: 31536000 });
  }
}

/** P22.01 AC-2 — persists (or clears, for cross-tenant) the operator's Studio client scope. See `STUDIO_SCOPE_COOKIE_NAME`'s comment. */
export async function setStudioClientScopeAction(tenantId: string | null): Promise<void> {
  const jar = await cookies();
  if (!tenantId) {
    jar.delete(STUDIO_SCOPE_COOKIE_NAME);
  } else {
    jar.set(STUDIO_SCOPE_COOKIE_NAME, tenantId, { httpOnly: false, secure: true, sameSite: 'lax', path: '/', maxAge: 2592000 });
  }
}

export interface OwnSession {
  id: string;
  issuedAt: string;
  expiresAt: string;
  lastSeenAt: string;
  current: boolean;
}

/** `GET /auth/sessions` — profile/security screen (P15's manifest `portal-profile` entry). */
export async function listOwnSessions(): Promise<OwnSession[]> {
  const result = await apiCall<{ data: OwnSession[] }>('GET', '/auth/sessions', {
    cookieHeader: await incomingCookieHeader(),
  });
  return result.body.data;
}

/** `DELETE /auth/sessions/{id}` — a foreign session id renders `not_found`, never `forbidden` (api-contracts.md §2). */
export async function revokeOwnSessionAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const sessionId = String(formData.get('sessionId') ?? '');
  try {
    await apiCall('DELETE', `/auth/sessions/${sessionId}`, {
      cookieHeader: await incomingCookieHeader(),
      csrfToken: await incomingCsrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

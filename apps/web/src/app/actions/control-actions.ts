'use server';

import { cookies } from 'next/headers';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME } from '../../lib/session';

/**
 * Control server actions (P15.19 — the real slice). `POST /control/users/
 * {id}/roles` and `POST /control/users/{id}/sessions/revoke` are the two
 * Control routes this session found genuinely implemented in apps/api.
 *
 * P15.19 AC-1 — "re-assert MFA before submission": `SessionGuard` already
 * requires `mfaVerified === true` for every authenticated route, session-
 * wide (`session.guard.ts`'s "I-ID2 is enforced for the whole session");
 * `roleChangeRequestSchema` carries no separate MFA-code field for a
 * genuine step-up challenge, so there is no additional backend mechanism to
 * call here beyond what `middleware.ts` already guarantees before this
 * screen is even reachable. Building a second, client-only "re-enter your
 * code" prompt with nothing on the server to verify it against would be a
 * fabricated control, not a real one — not added.
 */

async function cookieHeader(): Promise<string> {
  const jar = await cookies();
  return jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

async function csrfToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CSRF_COOKIE_NAME)?.value ?? null;
}

export interface FormActionState {
  error: string | null;
}

export async function changeRoleAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const userId = String(formData.get('userId') ?? '');
  const internalRole = String(formData.get('internalRole') ?? '');
  try {
    await apiCall('POST', `/control/users/${userId}/roles`, {
      body: { internalRole },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

export async function revokeUserSessionsAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const userId = String(formData.get('userId') ?? '');
  try {
    await apiCall('POST', `/control/users/${userId}/sessions/revoke`, {
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /control/consents/{id}/revoke` — SUPER_ADMIN, audited, ADR-0024: irreversible. */
export async function revokeConsentAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const consentId = String(formData.get('consentId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const reason = String(formData.get('reason') ?? '');
  try {
    await apiCall('POST', `/control/consents/${consentId}/revoke`, {
      body: { tenantId, reason },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

'use server';

import { cookies } from 'next/headers';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME } from '../../lib/session';

/**
 * Studio server actions (P15.14). `POST /studio/content-items/{id}/qa` is
 * the one Studio route this session found genuinely implemented in
 * apps/api — `HUMAN_REQUIRED` (ADR-0033), `QA_REVIEWER`-only, never
 * standing in for a tenant approval policy (FF-33).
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

/** T13/T14 — `findings.reason` is T14's mandatory-reason precondition when `verdict` is `fail`. */
export async function submitQaVerdictAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const contentItemId = String(formData.get('contentItemId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const verdict = String(formData.get('verdict') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();

  const body: { tenantId: string; verdict: string; findings?: { reason: string } } = { tenantId, verdict };
  if (verdict === 'fail') body.findings = { reason };

  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/qa`, {
      body,
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

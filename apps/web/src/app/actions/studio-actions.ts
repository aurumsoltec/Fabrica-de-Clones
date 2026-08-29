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

/** `POST /studio/digital-twins/{id}/provision` — OPERATIONS_MANAGER (`api-contracts.md` §4). The twin id is client-assigned in the path. */
export async function provisionTwinAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const twinId = String(formData.get('twinId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const consentId = String(formData.get('consentId') ?? '');
  const displayName = String(formData.get('displayName') ?? '');
  try {
    await apiCall('POST', `/studio/digital-twins/${twinId}/provision`, {
      body: { tenantId, consentId, displayName },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/voice-clones/{id}/verify-start` — OPERATIONS_MANAGER (`api-contracts.md` §4). */
export async function verifyStartVoiceCloneAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const voiceCloneId = String(formData.get('voiceCloneId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const consentId = String(formData.get('consentId') ?? '');
  const kind = String(formData.get('kind') ?? '');
  const displayName = String(formData.get('displayName') ?? '');
  const sampleAssetRefs = String(formData.get('sampleAssetRefs') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  try {
    await apiCall('POST', `/studio/voice-clones/${voiceCloneId}/verify-start`, {
      body: { tenantId, consentId, kind, displayName, sampleAssetRefs },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/ingestion/retry` — OPERATIONS_MANAGER, T11c (`api-contracts.md` §4): "retries asset copy only; never triggers a render (G-5)". */
export async function retryIngestionAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const contentItemId = String(formData.get('contentItemId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/ingestion/retry`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/requeue` — OPERATIONS_MANAGER (ADR-0036, P15.13): dispatches to T11c when the item is BLOCKED/ingestion_failed. */
export async function requeueContentItemAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const contentItemId = String(formData.get('contentItemId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/requeue`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** P22.05 — the generation-jobs grid's own per-row/bulk callers: same two routes above, plain arguments instead of `FormData` (the grid never renders a `<form>`). */
export async function retryJobIngestionAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/ingestion/retry`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

export async function requeueJobAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/requeue`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/generation-attempts/{id}/reconcile` — OPERATIONS_MANAGER (ADR-0036, P15.13): polls the provider once, never fabricates a duration. */
export async function reconcileAttemptAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const attemptId = String(formData.get('attemptId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  try {
    await apiCall('POST', `/studio/generation-attempts/${attemptId}/reconcile`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

export interface UpdateScriptResult {
  error: string | null;
  wordCount?: number;
  estimatedDurationSeconds?: number;
}

/** `PATCH /studio/content-items/{id}/script` — ADR-0037 (P22.02 AC-2). Called directly from the client editor's `onSave`, not via a `<form>` action. */
export async function updateStudioScriptAction(
  tenantId: string,
  contentItemId: string,
  body: string,
): Promise<UpdateScriptResult> {
  try {
    const result = await apiCall<{ wordCount: number; estimatedDurationSeconds: number }>(
      'PATCH',
      `/studio/content-items/${contentItemId}/script`,
      { body: { tenantId, body }, cookieHeader: await cookieHeader(), csrfToken: await csrfToken() },
    );
    return { error: null, wordCount: result.body.wordCount, estimatedDurationSeconds: result.body.estimatedDurationSeconds };
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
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

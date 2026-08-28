'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME } from '../../lib/session';

/**
 * Server actions for the Portal content pipeline (P15.05, P15.06, P15.07,
 * P15.08). Every mutation is a thin relay to the real `apps/api` T-numbered
 * transition routes (`api-contracts.md` §3.1-§3.3) — no workflow decision is
 * made in `apps/web` (FF-06: `content_item.state` changes only through the
 * engine, never a bare write this layer could imitate).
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

/**
 * P15.05 AC-2 — the `Idempotency-Key` is the `idempotencyKey` hidden field
 * the form embeds (generated once, client-side, when the form mounts — see
 * `content-request-form.tsx`), so a double submit (double-click before the
 * pending state disables the button) reuses the same value and has one
 * effect.
 */
export async function submitContentRequestAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const idempotencyKey = String(formData.get('idempotencyKey') ?? '');
  const references = String(formData.get('references') ?? '')
    .split('\n')
    .map((r) => r.trim())
    .filter(Boolean);

  const body: Record<string, unknown> = {
    objective: String(formData.get('objective') ?? ''),
    channel: String(formData.get('channel') ?? ''),
  };
  const subject = String(formData.get('subject') ?? '').trim();
  const campaignId = String(formData.get('campaignId') ?? '').trim();
  const guidance = String(formData.get('guidance') ?? '').trim();
  const format = String(formData.get('format') ?? '').trim();
  const priority = String(formData.get('priority') ?? '').trim();
  const desiredDate = String(formData.get('desiredDate') ?? '').trim();
  if (subject) body.subject = subject;
  if (campaignId) body.campaignId = campaignId;
  if (references.length > 0) body.references = references;
  if (guidance) body.guidance = guidance;
  if (format) body.format = format;
  if (priority) body.priority = priority;
  if (desiredDate) body.desiredDate = desiredDate;

  let requestId: string;
  try {
    const result = await apiCall<{ id: string }>('POST', '/content-requests', {
      body,
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
      idempotencyKey,
    });
    requestId = result.body.id;
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  redirect(`/portal/content?requested=${requestId}`);
}

async function postItemAction(
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<FormActionState> {
  try {
    await apiCall('POST', path, {
      body,
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
      idempotencyKey,
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/**
 * T05 — no body, `Idempotency-Key` only (api-contracts.md §3.2).
 * `idempotencyKey` is generated once, client-side, by the button's own
 * component (the same "one value per logical click" reasoning as the
 * request-submission form) — not regenerated here, which would defeat it.
 */
export async function approveScriptAction(itemId: string, idempotencyKey: string): Promise<FormActionState> {
  return postItemAction(`/content-items/${itemId}/script/approve`, undefined, idempotencyKey);
}

/** T06 — reason is mandatory; a missing one renders `validation_failed` (P15.06 AC-4). */
export async function rejectScriptAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const itemId = String(formData.get('itemId') ?? '');
  const reason = String(formData.get('reason') ?? '');
  const result = await postItemAction(`/content-items/${itemId}/script/reject`, { reason });
  if (result.error) return result;
  redirect(`/portal/content/${itemId}`);
}

/** T15 — no body, `Idempotency-Key` only. */
export async function approveVideoAction(itemId: string, idempotencyKey: string): Promise<FormActionState> {
  return postItemAction(`/content-items/${itemId}/video/approve`, undefined, idempotencyKey);
}

/** T16 — reason is mandatory. */
export async function rejectVideoAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const itemId = String(formData.get('itemId') ?? '');
  const reason = String(formData.get('reason') ?? '');
  const result = await postItemAction(`/content-items/${itemId}/video/reject`, { reason });
  if (result.error) return result;
  redirect(`/portal/content/${itemId}`);
}

/** T21 — no body. */
export async function cancelItemAction(itemId: string): Promise<FormActionState> {
  return postItemAction(`/content-items/${itemId}/cancel`);
}

/**
 * P15.07 AC-1/AC-3 — `MediaPlayer`'s `onRequestRefresh` callback (P19.05):
 * the primitive never mints a signed URL itself, only asks for a fresh one
 * near expiry. Each call is a fresh, independently authorized request
 * (security-architecture.md §6) — an expired or foreign item throws, which
 * the player's own refresh-error state (P19) renders, never a broken
 * `<video>`.
 */
export async function requestSignedMediaUrl(itemId: string): Promise<{ url: string; expiresAt: string }> {
  const result = await apiCall<{ url: string; expiresAt: string }>('GET', `/content-items/${itemId}/media/signed-url`, {
    cookieHeader: await cookieHeader(),
  });
  return result.body;
}

/**
 * `POST /consents/{id}/revoke` — P15.11 AC-5. Identity-owner-only, checked
 * server-side (`PortalGovernanceController.revokeOwn`'s own comment: not a
 * role list, `assertIsIdentityOwner`); any `portal_user` may submit, a
 * non-owner's attempt is denied by the real API, never hidden here (C-14).
 * ADR-0024 — irreversible.
 */
export async function revokeOwnConsentAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const consentId = String(formData.get('consentId') ?? '');
  const reason = String(formData.get('reason') ?? '');
  try {
    await apiCall('POST', `/consents/${consentId}/revoke`, {
      body: { reason },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

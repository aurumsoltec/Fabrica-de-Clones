'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME, ONBOARDING_COMPLETION_SEEN_COOKIE_NAME } from '../../lib/session';

/**
 * P21.02 — the two real writes the onboarding checklist performs itself
 * (§31.2's `KnowledgeUploader`/`ChannelConnector`). Knowledge upload is
 * direct-to-S3 (`api-contracts.md` §3.6 — "the API never receives large
 * bodies"): this module only ever relays the small JSON request/response
 * pair, never a file's bytes. Social-connection start is a thin redirect to
 * the real OAuth authorization URL the API already issues
 * (`api-contracts.md` §3.7) — `P21.02`'s own "Out of scope" note excludes
 * connection *mechanics* (P13.02/P15.11), not this one-shot start action,
 * which `P21.04` AC-3's channel selector also needs.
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

export interface UploadUrlTarget {
  url: string;
  expiresAt: string;
  requiredHeaders: Record<string, string>;
  sourceRef: string;
}

/**
 * Step 1 of the direct-to-S3 upload: get a presigned target. The browser
 * then `PUT`s the file bytes to `target.url` itself — this action never
 * touches file content.
 */
export async function getKnowledgeUploadUrlAction(contentType: string, maxByteLength: number): Promise<UploadUrlTarget> {
  const result = await apiCall<UploadUrlTarget>('POST', '/knowledge-sources/upload-url', {
    body: { contentType, maxByteLength },
    cookieHeader: await cookieHeader(),
    csrfToken: await csrfToken(),
  });
  return result.body;
}

/** Step 2: register the object the browser already placed at `sourceRef`. */
export async function registerKnowledgeSourceAction(input: {
  kind: string;
  declaredContentType: string;
  declaredByteSize: number;
  sourceRef: string;
}): Promise<FormActionState> {
  try {
    await apiCall('POST', '/knowledge-sources', {
      body: { ...input, origin: 'upload' },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

export async function deleteKnowledgeSourceAction(id: string): Promise<FormActionState> {
  try {
    await apiCall('DELETE', `/knowledge-sources/${id}`, {
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/**
 * AC-5/AC-6 — records that the §30.4 completion moment has rendered once, so
 * it is never re-shown on a later visit (`lib/onboarding.ts`'s
 * `hasSeenOnboardingCompletion`). Called once, client-side, on mount of the
 * hero itself (`completion-hero.tsx`) — not on the CTA click, so leaving the
 * page without clicking still counts as "shown".
 */
export async function markOnboardingCompletionSeenAction(): Promise<void> {
  const jar = await cookies();
  jar.set(ONBOARDING_COMPLETION_SEEN_COOKIE_NAME, '1', {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });
}

/**
 * `POST /social-connections/{platform}/start` then a real browser redirect
 * to the platform's own authorization URL — `state` is bound server-side to
 * the session (`api-contracts.md` §3.7), never generated or checked here.
 */
export async function startSocialConnectionAction(platform: string): Promise<FormActionState> {
  let authorizationUrl: string;
  try {
    const result = await apiCall<{ authorizationUrl: string; state: string }>(
      'POST',
      `/social-connections/${platform}/start`,
      { cookieHeader: await cookieHeader(), csrfToken: await csrfToken() },
    );
    authorizationUrl = result.body.authorizationUrl;
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  redirect(authorizationUrl);
}

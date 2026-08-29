'use server';

import { cookies } from 'next/headers';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME } from '../../lib/session';
import type {
  SocialConnectionView, UploadUrlResponse, KnowledgeSourceKind, KnowledgeSourceOrigin, StudioSourceChunksResponse,
  StudioDlqMessagesResponse, StudioQueueName,
} from '@vyra/contracts';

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

/** `DELETE /studio/scheduled-publications/{id}?tenantId=` — ADR-0037 (P22.07/P22.08). */
export async function cancelStudioScheduleAction(tenantId: string, publicationId: string): Promise<FormActionState> {
  try {
    await apiCall('DELETE', `/studio/scheduled-publications/${publicationId}?tenantId=${tenantId}`, {
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/qa-claim` — ADR-0037 (P22.06 AC-6): exclusive claim before review starts. */
export async function claimQaAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/qa-claim`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/qa-release` — ADR-0037 (P22.06 AC-6): releases a claim without submitting a verdict. */
export async function releaseQaAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/qa-release`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `GET /studio/content-items/{id}/media/signed-url?tenantId=` — ADR-0037 (P22.06 AC-8): QA media playback's signed URL, same `MediaPlayer` contract the Portal video-approval screen already uses (never a public bucket URL). */
export async function requestStudioSignedMediaUrl(tenantId: string, itemId: string): Promise<{ url: string; expiresAt: string }> {
  const result = await apiCall<{ url: string; expiresAt: string }>(
    'GET',
    `/studio/content-items/${itemId}/media/signed-url?tenantId=${tenantId}`,
    { cookieHeader: await cookieHeader() },
  );
  return result.body;
}

/** `GET /studio/qa-checklist?tenantId=` — ADR-0037 (P22.06 AC-3): the tenant's configured QA checklist items, active-only. An empty list means the tenant has none configured — never a fabricated default. */
export async function requestStudioQaChecklist(tenantId: string): Promise<{ id: string; label: string }[]> {
  const result = await apiCall<{ data: { id: string; label: string }[] }>(
    'GET',
    `/studio/qa-checklist?tenantId=${tenantId}`,
    { cookieHeader: await cookieHeader() },
  );
  return result.body.data;
}

/** `POST /studio/knowledge-sources/upload-url` — ADR-0037 (P22.04 AC-3): reuses P9's own presigned-upload target contract, explicit `tenantId`. No parsing happens here or in the browser — the returned URL is a raw S3 `PUT` target; P9's real ingestion pipeline parses the object once uploaded and registered. */
export async function studioKnowledgeUploadUrlAction(
  tenantId: string,
  contentType: string,
  maxByteLength: number,
): Promise<{ data: UploadUrlResponse | null; error: string | null }> {
  try {
    const result = await apiCall<UploadUrlResponse>('POST', '/studio/knowledge-sources/upload-url', {
      body: { tenantId, contentType, maxByteLength },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
    return { data: result.body, error: null };
  } catch (err) {
    return { data: null, error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

/** `POST /studio/knowledge-sources` — ADR-0037 (P22.04 AC-3): registers the object the browser already `PUT` to the presigned target above; P9's own ingestion pipeline picks it up from here, never a second one. */
export async function studioRegisterKnowledgeSourceAction(
  tenantId: string,
  kind: KnowledgeSourceKind,
  origin: KnowledgeSourceOrigin,
  declaredContentType: string,
  declaredByteSize: number,
  sourceRef: string,
): Promise<FormActionState> {
  try {
    await apiCall('POST', '/studio/knowledge-sources', {
      body: { tenantId, kind, origin, declaredContentType, declaredByteSize, sourceRef },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/script/lock` — ADR-0037 (P22.02 AC-6): acquires if free or already held by this operator. */
export async function lockScriptAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/script/lock`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/script/take-over` — ASM-P22-03: force-transfers the lock, audited. */
export async function takeOverScriptAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/script/take-over`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/script/release` — ADR-0037 (P22.02 AC-6): only the current holder may release. */
export async function releaseScriptAction(tenantId: string, contentItemId: string): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/script/release`, {
      body: { tenantId },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `GET /studio/queues/{queue}/dlq` — ADR-0037 (P22.05 AC-5): the queue console's DLQ detail, safe/redacted rows only. */
export async function studioDlqMessagesAction(
  queue: StudioQueueName,
): Promise<{ data: StudioDlqMessagesResponse | null; error: string | null }> {
  try {
    const result = await apiCall<StudioDlqMessagesResponse>('GET', `/studio/queues/${queue}/dlq`, {
      cookieHeader: await cookieHeader(),
    });
    return { data: result.body, error: null };
  } catch (err) {
    return { data: null, error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

/** `GET /studio/knowledge-sources/{id}/chunks?tenantId=` — ADR-0037 (P22.04 AC-4): the source drawer's chunk preview and coverage count. */
export async function studioSourceChunksAction(
  tenantId: string,
  sourceId: string,
): Promise<{ data: StudioSourceChunksResponse | null; error: string | null }> {
  try {
    const result = await apiCall<StudioSourceChunksResponse>(
      'GET',
      `/studio/knowledge-sources/${sourceId}/chunks?tenantId=${tenantId}`,
      { cookieHeader: await cookieHeader() },
    );
    return { data: result.body, error: null };
  } catch (err) {
    return { data: null, error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

/** `GET /studio/social-connections?tenantId=` — ADR-0037 (P22.08 AC-5): the bulk-scheduling modal's per-client channel picker, fetched lazily as each client enters the selection. */
export async function listStudioSocialConnectionsAction(tenantId: string): Promise<{ data: SocialConnectionView[]; error: string | null }> {
  try {
    const result = await apiCall<{ data: SocialConnectionView[] }>('GET', `/studio/social-connections?tenantId=${tenantId}`, {
      cookieHeader: await cookieHeader(),
    });
    return { data: result.body.data, error: null };
  } catch (err) {
    return { data: [], error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

/** `PATCH /studio/scheduled-publications/{id}` — ADR-0037 (P22.08 AC-4): drag/keyboard reschedule's server call. */
export async function rescheduleStudioPublicationAction(
  tenantId: string,
  publicationId: string,
  scheduledFor: string,
): Promise<FormActionState> {
  try {
    await apiCall('PATCH', `/studio/scheduled-publications/${publicationId}`, {
      body: { tenantId, scheduledFor },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** `POST /studio/content-items/{id}/schedule` — ADR-0037 (P22.08 AC-5): one call of the bulk-scheduling loop, per selected item. */
export async function scheduleStudioContentItemAction(
  tenantId: string,
  contentItemId: string,
  channelId: string,
  scheduledFor: string,
  mode: 'auto' | 'manual',
): Promise<FormActionState> {
  try {
    await apiCall('POST', `/studio/content-items/${contentItemId}/schedule`, {
      body: { tenantId, channelId, scheduledFor, mode },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
  } catch (err) {
    return { error: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
  return { error: null };
}

/** T13/T14 — `findings.reason` is T14's mandatory-reason precondition when `verdict` is `fail`. */
export async function submitQaVerdictAction(_prev: FormActionState, formData: FormData): Promise<FormActionState> {
  const contentItemId = String(formData.get('contentItemId') ?? '');
  const tenantId = String(formData.get('tenantId') ?? '');
  const verdict = String(formData.get('verdict') ?? '');
  const reason = String(formData.get('reason') ?? '').trim();
  const marksRaw = formData.get('marks');
  const checklistAnswersRaw = formData.get('checklistAnswers');

  const findings: {
    reason?: string;
    marks?: Array<{ atSeconds: number; note: string }>;
    checklistAnswers?: Array<{ itemId: string; confirmed: boolean }>;
  } = {};
  if (verdict === 'fail') findings.reason = reason;
  // P22.06 AC-4/AC-5 — marks travel with the QA record either way, so the
  // client's own downstream surface (P21.09, out of P22's scope) has them
  // to show regardless of which way the verdict went.
  if (typeof marksRaw === 'string' && marksRaw.length > 0) {
    try {
      findings.marks = JSON.parse(marksRaw);
    } catch {
      // Malformed client-side JSON is dropped, never sent raw — the verdict itself still submits.
    }
  }
  // P22.06 AC-3 — per-item confirmation, re-enforced server-side
  // (`assertChecklistConfirmed`) regardless of what this client sends.
  if (typeof checklistAnswersRaw === 'string' && checklistAnswersRaw.length > 0) {
    try {
      findings.checklistAnswers = JSON.parse(checklistAnswersRaw);
    } catch {
      // Malformed client-side JSON is dropped; the server-side gate still enforces confirmation.
    }
  }

  const body: { tenantId: string; verdict: string; findings?: typeof findings } = { tenantId, verdict };
  if (Object.keys(findings).length > 0) body.findings = findings;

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

'use server';

import { cookies } from 'next/headers';
import { apiCall, ApiError } from '../../lib/api';
import { CSRF_COOKIE_NAME } from '../../lib/session';

/**
 * P21.07 — `POST /content-items/{id}/schedule` (T17) and
 * `DELETE /scheduled-publications/{id}` (cancel/reschedule),
 * `api-contracts.md` §3.3. `FF-06`: this relays an intent, the workflow
 * engine decides — a refused schedule surfaces its real `code`, never a
 * client-guessed reason.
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

export interface ScheduleResult {
  ok: boolean;
  errorCode?: string;
}

export async function scheduleItemAction(itemId: string, channelId: string, scheduledFor: string): Promise<ScheduleResult> {
  try {
    await apiCall('POST', `/content-items/${itemId}/schedule`, {
      body: { channelId, scheduledFor, mode: 'manual' },
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, errorCode: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

/** Reschedule is cancel-then-reschedule — there is no dedicated "move" route (api-contracts.md §3.3 names only create + cancel). */
export async function rescheduleItemAction(
  scheduledPublicationId: string,
  itemId: string,
  channelId: string,
  scheduledFor: string,
): Promise<ScheduleResult> {
  const hdr = await cookieHeader();
  const csrf = await csrfToken();
  try {
    await apiCall('DELETE', `/scheduled-publications/${scheduledPublicationId}`, { cookieHeader: hdr, csrfToken: csrf });
    await apiCall('POST', `/content-items/${itemId}/schedule`, {
      body: { channelId, scheduledFor, mode: 'manual' },
      cookieHeader: hdr,
      csrfToken: csrf,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, errorCode: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

export async function cancelScheduleAction(scheduledPublicationId: string): Promise<ScheduleResult> {
  try {
    await apiCall('DELETE', `/scheduled-publications/${scheduledPublicationId}`, {
      cookieHeader: await cookieHeader(),
      csrfToken: await csrfToken(),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, errorCode: err instanceof ApiError ? err.problem.code : 'internal_error' };
  }
}

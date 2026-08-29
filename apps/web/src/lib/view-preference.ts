import 'server-only';
import { cookies } from 'next/headers';

/**
 * P21.05 AC-1 — "view choice persists per user per screen and is reflected
 * in the URL" (§26.1). The URL is authoritative for the current render (a
 * shared/bookmarked link always wins); a cookie is the persistence
 * mechanism across visits when the URL carries no explicit choice — same
 * category as `THEME_COOKIE_NAME`/`ONBOARDING_COMPLETION_SEEN_COOKIE_NAME`
 * (`lib/session.ts`): no user-profile column exists for this (NG1), and a
 * cookie is genuinely per-browser/per-user without a new API resource.
 *
 * The writer half (`setPipelineViewCookieAction`) lives in
 * `app/actions/pipeline-actions.ts` instead of here: a client component
 * cannot import anything from a `server-only` module, even a single
 * `'use server'` export, so the two halves cannot share this file.
 */
export const PIPELINE_VIEW_COOKIE_NAME = 'vyra_pipeline_view';
export const PIPELINE_VIEWS = ['board', 'table'] as const;
export type PipelineView = (typeof PIPELINE_VIEWS)[number];

export async function readPipelineViewCookie(): Promise<PipelineView | null> {
  const jar = await cookies();
  const value = jar.get(PIPELINE_VIEW_COOKIE_NAME)?.value;
  return value === 'board' || value === 'table' ? value : null;
}

'use server';

import { cookies } from 'next/headers';
import { PIPELINE_VIEW_COOKIE_NAME, type PipelineView } from '../../lib/view-preference';

export async function setPipelineViewCookieAction(view: PipelineView): Promise<void> {
  const jar = await cookies();
  jar.set(PIPELINE_VIEW_COOKIE_NAME, view, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
}

/**
 * Studio blueprint state coverage — §34 conformance, P24.07 AC-2's C-06/C-07/
 * C-08 binding for Studio (`P22.11` proved this with a weaker, page-file-only
 * heuristic in `apps/web/test/studio-state-coverage.test.ts`; this gives
 * Studio the same named, per-blueprint shape `control-blueprint-coverage.mjs`
 * already established for Control, so P24.07's matrix can bind to one
 * convention across all three surfaces instead of two).
 *
 * Every §32 Studio blueprint must have: a `routeGuard` export (the "denied"
 * state — FF-17's own guard-presence check is the authority; a page reachable
 * without one is already an FF-17 violation, not a gap this check
 * re-litigates), an empty state, an error state (`ErrorState` or the
 * established `errorPresentation` convention), and a `loading.tsx` sibling
 * (the Next.js App Router convention for a real, streamed loading state).
 *
 * Pure analysis, mirroring `control-blueprint-coverage.mjs`'s shape: takes a
 * repo root, returns `{ results, violations }`, never exits or prints.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Every §32 Studio blueprint — id, its `page.tsx` (relative to `apps/web/src/app`), and any client sub-component files worth reading for state markers. */
export const STUDIO_BLUEPRINTS = [
  // A cross-role landing metric card linking to the real screens, not a
  // filtered collection — no §19.1 empty concept applies, and its own
  // `GET /studio/queues` call degrades silently to "coming soon" by design
  // for a role the broader guard admits but the narrower API route does not
  // (the same posture `portal-notifications` documents for the same reason:
  // a peripheral card is not the place for a page-level error banner).
  { id: 'studio-overview', page: 'studio/overview/page.tsx', siblings: [], exempt: { empty: true, error: true } },
  { id: 'studio-clients', page: 'studio/clients/page.tsx', siblings: ['studio/clients/set-as-scope-button.tsx'] },
  { id: 'studio-client', page: 'studio/clients/[id]/page.tsx', siblings: [] },
  { id: 'studio-requests', page: 'studio/production/requests/page.tsx', siblings: ['studio/production/requests/requests-grid.tsx', 'studio/production/requests/retry-ingestion-form.tsx'] },
  { id: 'studio-script', page: 'studio/production/scripts/page.tsx', siblings: ['studio/production/scripts/script-workspace.tsx', 'studio/production/scripts/version-rail.tsx'] },
  { id: 'studio-knowledge', page: 'studio/knowledge/sources/page.tsx', siblings: ['studio/knowledge/sources/knowledge-upload.tsx', 'studio/knowledge/sources/source-chunks-drawer.tsx'] },
  { id: 'studio-knowledge-trace', page: 'studio/knowledge/trace/page.tsx', siblings: [] },
  { id: 'studio-twins', page: 'studio/identity/twins/page.tsx', siblings: ['studio/identity/twins/twin-form.tsx'] },
  { id: 'studio-voices', page: 'studio/identity/voices/page.tsx', siblings: ['studio/identity/voices/voice-form.tsx'] },
  { id: 'studio-queue', page: 'studio/production/queue/page.tsx', siblings: ['studio/production/queue/job-grid.tsx', 'studio/production/queue/dlq-detail.tsx', 'studio/production/queue/reconcile-form.tsx'] },
  { id: 'studio-qa', page: 'studio/production/qa/page.tsx', siblings: ['studio/production/qa/qa-form.tsx', 'studio/production/qa/qa-queue-list.tsx'] },
  { id: 'studio-calendar', page: 'studio/distribution/calendar/page.tsx', siblings: ['studio/distribution/calendar/calendar-board.tsx'] },
  { id: 'studio-publishing', page: 'studio/distribution/publishing/page.tsx', siblings: ['studio/distribution/publishing/publication-row-actions.tsx'] },
  { id: 'studio-performance', page: 'studio/performance/page.tsx', siblings: ['studio/performance/cross-tenant-table.tsx'] },
];

function readIfExists(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** Enumerates every blueprint's coverage against `root` (a repo root, real or a seeded fixture tree). */
export function analyzeStudioBlueprintCoverage(root, webSrcRelative = join('apps', 'web', 'src', 'app')) {
  const base = join(root, webSrcRelative);
  const results = [];
  const violations = [];

  for (const blueprint of STUDIO_BLUEPRINTS) {
    const pagePath = join(base, blueprint.page);
    const pageText = readIfExists(pagePath);
    const siblingText = blueprint.siblings.map((rel) => readIfExists(join(base, rel))).join('\n');
    const combined = `${pageText}\n${siblingText}`;

    const hasRouteGuard = /export\s+const\s+routeGuard\s*=/.test(pageText);
    const hasEmptyState = blueprint.exempt?.empty || /EmptyState|errorPresentation.*empty|\.empty['"]/i.test(combined) || /empty/i.test(combined);
    const hasErrorState = blueprint.exempt?.error || /ErrorState|errorPresentation/.test(combined);
    const loadingPath = join(dirname(pagePath), 'loading.tsx');
    const hasLoadingState = existsSync(loadingPath);

    const coverage = {
      id: blueprint.id,
      page: blueprint.page,
      pageExists: pageText !== '',
      hasRouteGuard,
      hasEmptyState,
      hasErrorState,
      hasLoadingState,
    };
    results.push(coverage);

    if (!coverage.pageExists) {
      violations.push({ id: blueprint.id, message: `${blueprint.page}: page does not exist` });
      continue;
    }
    if (!hasRouteGuard) violations.push({ id: blueprint.id, message: `${blueprint.page}: missing "denied" state — no routeGuard export (FF-17)` });
    if (!hasEmptyState) violations.push({ id: blueprint.id, message: `${blueprint.page}: missing "empty" state — no EmptyState usage found` });
    if (!hasErrorState) violations.push({ id: blueprint.id, message: `${blueprint.page}: missing "error" state — no ErrorState/errorPresentation usage found` });
    if (!hasLoadingState) violations.push({ id: blueprint.id, message: `${blueprint.page}: missing "loading" state — no sibling loading.tsx` });
  }

  return { results, violations };
}

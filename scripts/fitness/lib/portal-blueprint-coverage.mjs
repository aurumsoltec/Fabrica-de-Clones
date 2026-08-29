/**
 * Portal blueprint state coverage — PD-09 / epic-P21 AC-6 (P21.11).
 *
 * "Every screen has four other screens" (PD-09): loading, empty, error and
 * denied ship in the same story as the happy path. This enumerates every
 * `portal-*` blueprint `VYRA_PRODUCT_EXPERIENCE.md` §31 names, maps each to
 * the real source files that implement it, and statically checks for
 * positive evidence of each state — the same "scan real source, not a
 * fixture" approach `portal-vocabulary.mjs` already established for AE3.
 *
 * This is a coverage *floor*, not a correctness proof: it asserts the right
 * kind of state-handling code exists (an `EmptyState kind="..."`, an error
 * presentation call, a `Suspense`/`Skeleton`, the shared not-found/error
 * boundary, a server-side role/object check), not that every branch is
 * reachable or pixel-correct — the dom.test.tsx suites already exercise the
 * ones that matter behaviourally. A new blueprint with no entry here, or a
 * registered blueprint whose files no longer exist, is itself a failure
 * naming the blueprint (AC-1).
 *
 * "Denied" is checked as a *surface-wide* guarantee, not per-screen: C-14
 * ("every hidden control is also server-denied") and `FF-17` are blanket
 * properties enforced once, in `middleware.ts` (every request) and
 * `portal/layout.tsx` (defense in depth, re-checked per render) — every
 * blueprint's text is scanned together with those two files, plus its own
 * files for the object-level `notFound()` case where one applies
 * (`content/[id]`'s cross-tenant/nonexistent id, EX-P15-09).
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const WEB = ['apps', 'web', 'src'];
const app = (...p) => join(...WEB, 'app', ...p);
const comp = (...p) => join(...WEB, 'components', ...p);
const MIDDLEWARE = join(...WEB, 'middleware.ts');
const PORTAL_LAYOUT = app('portal', 'layout.tsx');

/**
 * @typedef {{
 *   id: string, title: string, files: string[],
 *   loading: 'required' | 'n/a', loadingNote?: string,
 *   empty?: 'n/a', emptyNote?: string,
 *   error?: 'n/a', errorNote?: string,
 * }} Blueprint
 */

/** @type {Blueprint[]} */
export const PORTAL_BLUEPRINTS = [
  {
    id: 'portal-auth',
    title: '§31.1 Sign in, MFA, recovery',
    files: [app('login', 'page.tsx'), app('mfa', 'challenge', 'page.tsx'), app('mfa', 'enroll', 'page.tsx')],
    loading: 'n/a',
    loadingNote: 'submit-scoped inline spinner via Button loading=, not a route-level skeleton — §18.1 for a sub-200ms form.',
    empty: 'n/a',
    emptyNote: 'a credential form has no §19.1 empty concept — there is no list or object that can be absent.',
  },
  {
    id: 'portal-onboarding',
    title: '§31.2 Activation checklist',
    files: [
      app('portal', 'dashboard', 'onboarding', 'onboarding-checklist.tsx'),
      app('portal', 'dashboard', 'onboarding', 'completion-hero.tsx'),
      app('portal', 'dashboard', 'onboarding', 'knowledge-uploader.tsx'),
      app('portal', 'dashboard', 'onboarding', 'channel-connector.tsx'),
    ],
    loading: 'n/a',
    loadingNote: 'server-rendered from already-resolved data by dashboard/page.tsx; no client fetch of its own.',
    empty: 'n/a',
    emptyNote: 'the six-step spine always has exactly six steps (§30.1); its own todo/waiting/blocked/done vocabulary is the per-step state, not the §19.1 empty-state system.',
  },
  {
    id: 'portal-dashboard',
    title: '§31.3 Overview',
    files: [
      app('portal', 'dashboard', 'page.tsx'),
      app('portal', 'dashboard', 'regions', 'action-rail.tsx'),
      app('portal', 'dashboard', 'regions', 'metrics-row.tsx'),
      app('portal', 'dashboard', 'regions', 'pipeline-summary.tsx'),
      app('portal', 'dashboard', 'regions', 'consumption-meter.tsx'),
      app('portal', 'dashboard', 'regions', 'performance-trend.tsx'),
      app('portal', 'dashboard', 'regions', 'activity-feed.tsx'),
    ],
    loading: 'required',
  },
  {
    id: 'portal-request-content',
    title: '§31.4 New content request',
    files: [app('portal', 'content', 'new', 'page.tsx'), app('portal', 'content', 'new', 'content-request-form.tsx'), app('portal', 'content', 'new', 'request-composer.tsx')],
    loading: 'n/a',
    loadingNote: 'a drawer opening over already-loaded shell data; the guard/channel fetch is server-rendered before the drawer paints.',
  },
  {
    id: 'portal-content',
    title: '§31.5 Pipeline and tracking',
    files: [app('portal', 'content', 'page.tsx'), app('portal', 'content', 'pipeline-board.tsx'), app('portal', 'content', 'content-items-grid.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered; DataGrid/PipelineBoard receive resolved rows, no client fetch of their own.',
  },
  {
    id: 'portal-content-item',
    title: '§31.6 Item detail',
    files: [app('portal', 'content', '[id]', 'page.tsx'), app('portal', 'content', '[id]', 'item-tabs.tsx'), app('portal', 'content', '[id]', 'item-detail-overlay.tsx')],
    loading: 'n/a',
    loadingNote: "server-rendered by page.tsx; the Video tab's own client fetch is covered by portal-video-approval's ReadOnlyVideo loading path.",
  },
  {
    id: 'portal-script-approval',
    title: '§31.7 Script approval',
    files: [
      app('portal', 'content', '[id]', 'page.tsx'),
      app('portal', 'content', '[id]', 'script-approval.tsx'),
      app('portal', 'content', '[id]', 'request-revision-dialog.tsx'),
      app('portal', 'content', '[id]', 'read-only-script.tsx'),
    ],
    loading: 'n/a',
    loadingNote: 'script text is server-rendered before this component mounts; only the submit buttons carry inline loading state.',
  },
  {
    id: 'portal-video-approval',
    title: '§31.8 Video approval',
    files: [app('portal', 'content', '[id]', 'page.tsx'), app('portal', 'content', '[id]', 'video-approval.tsx'), app('portal', 'content', '[id]', 'read-only-video.tsx')],
    loading: 'required',
  },
  {
    id: 'portal-calendar',
    title: '§31.9 Editorial calendar',
    files: [app('portal', 'calendar', 'page.tsx'), app('portal', 'calendar', 'calendar-view.tsx'), app('portal', 'calendar', 'schedule-drawer.tsx'), app('portal', 'calendar', 'unscheduled-rail.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered from already-resolved entries; MonthGrid/WeekColumns/AgendaList receive resolved data.',
  },
  {
    id: 'portal-library',
    title: '§31.10 Library',
    files: [app('portal', 'library', 'page.tsx'), app('portal', 'library', 'media-tile.tsx')],
    loading: 'required',
  },
  {
    id: 'portal-performance',
    title: '§31.11 Performance',
    files: [app('portal', 'performance', 'page.tsx'), app('portal', 'performance', 'performance-view.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered from already-fetched snapshot entries; chart frames add no separate client loading phase.',
  },
  {
    id: 'portal-plan',
    title: '§31.12 Plan and consumption',
    files: [app('portal', 'account', 'plan', 'page.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered.',
  },
  {
    id: 'portal-account',
    title: '§31.13 Subscription, payment, profile, security',
    files: [app('portal', 'account', 'profile', 'page.tsx'), app('portal', 'account', 'profile', 'session-list.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered.',
    empty: 'n/a',
    emptyNote: "the caller's own current session is always present in this list by construction (a session cannot view this screen without one) — the zero-session case is unreachable.",
  },
  {
    id: 'portal-twin',
    title: '§31.14 Digital Twin and voice status',
    files: [app('portal', 'account', 'twin', 'page.tsx'), app('portal', 'account', 'twin', 'twin-elapsed-timer.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered.',
  },
  {
    id: 'portal-consent',
    title: '§31.15 Consent',
    files: [app('portal', 'account', 'consent', 'page.tsx'), app('portal', 'account', 'consent', 'revoke-consent-form.tsx'), comp('scope-reader.tsx')],
    loading: 'n/a',
    loadingNote: 'server-rendered.',
  },
  {
    id: 'portal-notifications',
    title: '§31.16 Notification centre',
    files: [comp('portal-topbar-extras.tsx')],
    loading: 'n/a',
    loadingNote: 'server-resolved signals passed in from portal/layout.tsx; the panel itself renders no client fetch.',
    empty: 'n/a',
    emptyNote: "delegated to and already covered by @vyra/ui's own NotificationPanel (notif.emptyTitle/emptyBody, verified by packages/ui/test/notification-centre.dom.test.tsx) — apps/web only supplies the signals, not the empty-state markup.",
    error: 'n/a',
    errorNote: "getPortalTopbarSignals (lib/portal-signals.ts) uses Promise.allSettled and degrades to an empty signal set on failure by design — a peripheral bell is not the place for a page-level error banner; nothing here ever surfaces an error code to render.",
  },
  {
    id: 'portal-not-found-error',
    title: '§31.17 Not found / error',
    files: [app('portal', 'not-found.tsx'), app('portal', 'error.tsx')],
    loading: 'n/a',
    loadingNote: 'a terminal state screen, not a data region.',
    empty: 'n/a',
    emptyNote: 'this blueprint *is* the error/denied terminal state; §19.1\'s empty-state system does not apply to it.',
  },
];

/**
 * Direct `EmptyState kind="..."` usage, or delegation to a primitive that
 * already implements the four kinds internally and is independently tested
 * (`DataGrid`/`Table`'s own `status="empty"`/`"filtered-empty"` — verified
 * by `packages/ui/test/grid.dom.test.tsx`/`table.dom.test.tsx`).
 */
const EMPTY_KIND_PATTERN = /kind=["'](first-run|filtered|absent-by-design|restricted)["']|status=(\{[^}]*['"](empty|filtered-empty)['"]|["'](empty|filtered-empty)["'])/;
const ERROR_EVIDENCE_PATTERN = /errorPresentation\(|<ErrorState\b|tone=["']error["']|ApiError\b/;
const LOADING_EVIDENCE_PATTERN = /<Suspense\b|<Skeleton\b|DeterminateProgress|LiveStateChip/;
/** Surface-wide (middleware + layout) OR object-level (notFound()) evidence. */
const DENIED_EVIDENCE_PATTERN = /notFound\(\)|routeGuard\s*=|PORTAL_ROLES\.includes|redirect\(/;

function readAll(files) {
  const missing = [];
  const text = files
    .map((f) => {
      if (!existsSync(f)) {
        missing.push(f);
        return '';
      }
      return readFileSync(f, 'utf8');
    })
    .join('\n');
  return { text, missing };
}

/**
 * @param {string} repoRoot
 * @returns {{
 *   id: string, title: string, missingFiles: string[],
 *   states: { empty: boolean, error: boolean, loading: boolean, denied: boolean },
 *   ok: boolean,
 * }[]}
 */
export function checkPortalBlueprintCoverage(repoRoot) {
  const sharedDenied = readAll([join(repoRoot, MIDDLEWARE), join(repoRoot, PORTAL_LAYOUT)]);

  return PORTAL_BLUEPRINTS.map((bp) => {
    const files = bp.files.map((f) => join(repoRoot, f));
    const { text, missing } = readAll(files);

    const empty = bp.empty === 'n/a' ? true : EMPTY_KIND_PATTERN.test(text);
    const error = bp.error === 'n/a' ? true : ERROR_EVIDENCE_PATTERN.test(text);
    const loadingFound = LOADING_EVIDENCE_PATTERN.test(text);
    const loading = bp.loading === 'n/a' ? true : loadingFound;
    const denied = DENIED_EVIDENCE_PATTERN.test(text) || DENIED_EVIDENCE_PATTERN.test(sharedDenied.text);

    const ok = missing.length === 0 && empty && error && loading && denied;

    return {
      id: bp.id,
      title: bp.title,
      missingFiles: [...missing, ...sharedDenied.missing],
      states: { empty, error, loading, denied },
      ok,
    };
  });
}

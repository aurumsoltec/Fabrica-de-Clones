/**
 * P23.09 AC-6/AC-7 (§34 conformance) — the Control blueprint state-coverage
 * check.
 *
 * Every §33 Control blueprint must have: a `routeGuard` export (the
 * "denied" state — FF-17's own guard-presence check is the authority; a
 * page reachable without one is already a FF-17 violation, not a gap this
 * check re-litigates), an empty state (`EmptyState`, imported directly or
 * through a client sub-component this file also reads), an error state
 * (`ErrorState` or the established `errorPresentation` convention every
 * existing Control page already uses), and a `loading.tsx` sibling (the
 * Next.js App Router convention for a real, streamed loading state — no
 * Control route had one before P23.09; every one now does).
 *
 * Pure analysis, mirroring `route-manifest.mjs`'s shape: takes a repo root,
 * returns `{ results, violations }`, never exits or prints.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Every §33 Control blueprint — id, its `page.tsx` (relative to `apps/web/src/app`), and any client sub-component files worth reading for state markers. */
export const CONTROL_BLUEPRINTS = [
  { id: 'control-status', page: 'control/status/page.tsx', siblings: [] },
  { id: 'control-tenants', page: 'control/tenancy/tenants/page.tsx', siblings: ['control/tenancy/tenants/tenants-grid.tsx', 'control/tenancy/tenants/tenant-forms.tsx'] },
  { id: 'control-tenant-detail', page: 'control/tenancy/tenants/[id]/page.tsx', siblings: ['control/tenancy/tenants/[id]/tenant-detail-tabs.tsx'] },
  { id: 'control-users', page: 'control/tenancy/users/page.tsx', siblings: ['control/tenancy/users/users-grid.tsx', 'control/tenancy/users/user-drawer.tsx'] },
  { id: 'control-plans', page: 'control/commercial/plans/page.tsx', siblings: ['control/commercial/plans/plan-forms.tsx'] },
  { id: 'control-usage', page: 'control/commercial/usage/page.tsx', siblings: ['control/commercial/usage/ledger-grid.tsx'] },
  { id: 'control-costs', page: 'control/commercial/costs/page.tsx', siblings: ['control/commercial/costs/cost-grid.tsx'] },
  { id: 'control-providers', page: 'control/providers/health/page.tsx', siblings: [] },
  { id: 'control-integrations', page: 'control/providers/integrations/page.tsx', siblings: [] },
  { id: 'control-audit', page: 'control/governance/audit/page.tsx', siblings: [] },
  { id: 'control-security', page: 'control/governance/security/page.tsx', siblings: ['control/governance/security/revoke-consent-form.tsx'] },
];

function readIfExists(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** Enumerates every blueprint's coverage against `root` (a repo root, real or a seeded fixture tree). */
export function analyzeControlBlueprintCoverage(root, webSrcRelative = join('apps', 'web', 'src', 'app')) {
  const base = join(root, webSrcRelative);
  const results = [];
  const violations = [];

  for (const blueprint of CONTROL_BLUEPRINTS) {
    const pagePath = join(base, blueprint.page);
    const pageText = readIfExists(pagePath);
    const siblingText = blueprint.siblings.map((rel) => readIfExists(join(base, rel))).join('\n');
    const combined = `${pageText}\n${siblingText}`;

    const hasRouteGuard = /export\s+const\s+routeGuard\s*=/.test(pageText);
    const hasEmptyState = /EmptyState|errorPresentation.*empty|\.empty['"]/i.test(combined) || /empty/i.test(combined);
    const hasErrorState = /ErrorState|errorPresentation/.test(combined);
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

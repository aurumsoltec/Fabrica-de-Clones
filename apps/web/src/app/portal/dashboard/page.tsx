import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { EmptyState, Grid, LDashboard, translate } from '@vyra/ui';
import { getOnboardingSnapshot, hasSeenOnboardingCompletion } from '../../../lib/onboarding';
import { apiCall, ApiError } from '../../../lib/api';
import { OnboardingChecklist } from './onboarding/onboarding-checklist';
import { CompletionHero } from './onboarding/completion-hero';
import { ActionRail, ActionRailSkeleton } from './regions/action-rail';
import { MetricsRow, MetricsRowSkeleton } from './regions/metrics-row';
import { PipelineSummary, PipelineSummarySkeleton } from './regions/pipeline-summary';
import { ConsumptionMeter, ConsumptionMeterSkeleton } from './regions/consumption-meter';
import { PerformanceTrend, PerformanceTrendSkeleton } from './regions/performance-trend';
import { ActivityFeed, ActivityFeedSkeleton } from './regions/activity-feed';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

async function cookieHeader(): Promise<string> {
  const jar = await cookies();
  return jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

/**
 * P21.02 AC-5 + P21.03 — `portal-dashboard` is one screen id with three
 * mutually exclusive renders, decided top-down before any region streams:
 *
 * 1. Onboarding incomplete → the checklist *is* the Portal home.
 * 2. Just completed, never shown → the §30.4 hero, exactly once.
 * 3. Otherwise → the real dashboard (§31.3): action rail → metrics →
 *    pipeline/consumption → performance/activity, each region its own
 *    Suspense boundary so a slow one never delays the action rail (AC-3).
 */
export default async function PortalDashboardPage() {
  const cookieHdr = await cookieHeader();

  const onboarding = await getOnboardingSnapshot(cookieHdr);
  if (!onboarding.complete) {
    return <OnboardingChecklist snapshot={onboarding} />;
  }

  const seen = await hasSeenOnboardingCompletion();
  if (!seen) {
    return <CompletionHero />;
  }

  // AC-6 — first-run: the tenant has never created a content item. Decided
  // once, up front (it replaces rows 2-4 and removes the action rail
  // entirely), not per-region.
  let everHadContent = true;
  try {
    const result = await apiCall<{ data: readonly unknown[] }>('GET', '/content-items?limit=1', { cookieHeader: cookieHdr });
    everHadContent = result.body.data.length > 0;
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    // Load failure here is not first-run — fall through to the normal
    // dashboard, whose own regions render their own error states.
  }

  if (!everHadContent) {
    return (
      <LDashboard>
        <EmptyState
          kind="first-run"
          title={translate('dashboard.firstRunTitle')}
          body={translate('dashboard.firstRunBody')}
          primaryAction={
            <a href="/portal/content/new" className="vyra-button vyra-button-primary">
              {translate('contentRequest.newCta')}
            </a>
          }
        />
      </LDashboard>
    );
  }

  return (
    <LDashboard>
      <Suspense fallback={<ActionRailSkeleton />}>
        <ActionRail />
      </Suspense>

      <Suspense fallback={<MetricsRowSkeleton />}>
        <MetricsRow />
      </Suspense>

      <Grid className="vyra-dashboard-row-3">
        <Suspense fallback={<PipelineSummarySkeleton />}>
          <PipelineSummary />
        </Suspense>
        <Suspense fallback={<ConsumptionMeterSkeleton />}>
          <ConsumptionMeter />
        </Suspense>
      </Grid>

      <Grid className="vyra-dashboard-row-4">
        <Suspense fallback={<PerformanceTrendSkeleton />}>
          <PerformanceTrend />
        </Suspense>
        <Suspense fallback={<ActivityFeedSkeleton />}>
          <ActivityFeed />
        </Suspense>
      </Grid>
    </LDashboard>
  );
}

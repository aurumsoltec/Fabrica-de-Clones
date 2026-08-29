import { cookies } from 'next/headers';
import { Card, Banner, EmptyState, translate } from '@vyra/ui';
import { Meter } from '@vyra/ui/charts';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

interface PlanView {
  id: string;
  code: string;
  name: string;
  minutesPerCycle: number | null;
}
interface SubscriptionView {
  status: 'active' | 'suspended' | 'cancelled';
  paymentStatus: 'pending' | 'paid' | 'overdue' | 'suspended';
}
interface SubscriptionResponse {
  plan: PlanView | null;
  subscription: SubscriptionView | null;
}
interface UsageCycleResponse {
  cycleId: string | null;
  entitlementSeconds: number | null;
  remainingSeconds: number | null;
}

const APPROACHING_THRESHOLD = 0.2;

/**
 * §31.12/§31.13 `portal-plan`. AC-1 — hero consumption meter folded from
 * the ledger (`GET /usage/current-cycle`'s own doc comment: "derived from
 * the ledger fold"). AC-1's reserved-vs-committed split is the same
 * documented gap as `P21.03`'s dashboard consumption meter — no field
 * anywhere splits them; the real folded total renders honestly instead.
 * AC-2 — three distinct threshold states. AC-3 — `ADR-0029`/NG6: payment
 * absence is stated as a deliberate product decision, never "coming soon".
 */
export default async function PlanPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let subscription: SubscriptionResponse | null = null;
  let cycle: UsageCycleResponse | null = null;
  let loadError: string | null = null;
  try {
    const [subResult, cycleResult] = await Promise.all([
      apiCall<SubscriptionResponse>('GET', '/subscription', { cookieHeader: cookieHdr }),
      apiCall<UsageCycleResponse>('GET', '/usage/current-cycle', { cookieHeader: cookieHdr }),
    ]);
    subscription = subResult.body;
    cycle = cycleResult.body;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  if (loadError) {
    const presentation = errorPresentation(loadError);
    return (
      <Card variant="panel" title={translate('plan.loadErrorTitle')}>
        <p className="vyra-type-body-md">{presentation?.message}</p>
        <p className="vyra-type-body-sm">{presentation?.nextAction}</p>
      </Card>
    );
  }

  const hasCycle = cycle?.cycleId && cycle.entitlementSeconds !== null && cycle.remainingSeconds !== null;
  const entitlement = cycle?.entitlementSeconds ?? 0;
  const remaining = cycle?.remainingSeconds ?? 0;
  const used = entitlement - remaining;
  const ratio = entitlement > 0 ? remaining / entitlement : 0;
  const threshold: 'healthy' | 'approaching' | 'exhausted' = remaining <= 0 ? 'exhausted' : ratio <= APPROACHING_THRESHOLD ? 'approaching' : 'healthy';

  return (
    <div>
      <Card variant="metric" title={translate('plan.title')}>
        {hasCycle ? (
          <>
            <Meter
              label={translate('dashboard.consumptionMeterLabel')}
              value={used}
              target={entitlement}
              max={entitlement}
              valueFormatter={(s) => translate('dashboard.consumptionMinutes', undefined, { minutes: Math.floor(s / 60) })}
            />
            <p className="vyra-type-body-sm" data-threshold={threshold}>
              {threshold === 'exhausted' && translate('dashboard.consumptionExhausted')}
              {threshold === 'approaching' && translate('dashboard.consumptionApproaching')}
              {threshold === 'healthy' && translate('dashboard.consumptionHealthy')}
            </p>
          </>
        ) : (
          <EmptyState kind="absent-by-design" title={translate('plan.noActiveCycleTitle')} body={translate('plan.noActiveCycle')} />
        )}
      </Card>

      <Card variant="metric" title={translate('plan.subscriptionTitle')}>
        {subscription?.plan && subscription.subscription ? (
          <div>
            <p className="vyra-type-body-md">{translate('plan.planLabel')}: {subscription.plan.name}</p>
            <p className="vyra-type-body-sm">{translate(`plan.subscriptionStatus.${subscription.subscription.status}` as Parameters<typeof translate>[0])}</p>
            {subscription.subscription.status === 'suspended' && (
              <Banner scope="region" tone="error" message={translate('plan.suspendedBlocksActions')} />
            )}
            {subscription.subscription.paymentStatus === 'overdue' && (
              <Banner scope="global" tone="warning" message={translate('condition.subscriptionPastDue')} />
            )}
          </div>
        ) : (
          <EmptyState kind="absent-by-design" title={translate('plan.noSubscriptionTitle')} body={translate('plan.noSubscription')} />
        )}
        {/* ADR-0029/NG6 — stated as a deliberate absence, never "coming soon". */}
        <p className="vyra-type-body-sm">{translate('plan.selfServePaymentAbsent')}</p>
      </Card>
    </div>
  );
}

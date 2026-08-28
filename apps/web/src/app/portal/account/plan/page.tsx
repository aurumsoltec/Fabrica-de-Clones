import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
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

interface SubscriptionResponse {
  plan: PlanView | null;
  subscription: { paymentStatus: string } | null;
}

interface UsageCycleResponse {
  cycleId: string | null;
  entitlementSeconds: number | null;
  remainingSeconds: number | null;
}

/**
 * P15.11 AC-1/AC-2/AC-3 — real binding to `GET /subscription` and `GET
 * /usage/current-cycle` (`api-contracts.md` §3.5). FR-BL01 — read-only: no
 * payment action is offered here (that is Control's `PATCH
 * /control/subscriptions/{id}/payment`, an ADMIN-only route). `payment
 * Status` has no matching `packages/ui` status vocabulary (`subscription`'s
 * table covers `subscription.status`, not `paymentStatus`) — rendered as
 * plain text, the same choice `twin/page.tsx` makes for voice-clone status.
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

  return (
    <div>
      <Card variant="metric" title={translate('plan.title')}>
        {subscription?.plan && subscription.subscription ? (
          <div>
            <p className="vyra-type-body-md">{translate('plan.planLabel')}: {subscription.plan.name}</p>
            <p className="vyra-type-body-sm">{translate('plan.paymentStatusLabel')}: {subscription.subscription.paymentStatus}</p>
          </div>
        ) : (
          <p className="vyra-type-body-md">{translate('plan.noSubscription')}</p>
        )}
      </Card>
      <Card variant="metric" title={translate('plan.cycleLabel')}>
        {cycle?.cycleId ? (
          <p className="vyra-type-body-md">{translate('plan.remainingLabel')}: {cycle.remainingSeconds ?? 0}s / {cycle.entitlementSeconds ?? 0}s</p>
        ) : (
          <p className="vyra-type-body-md">{translate('plan.noActiveCycle')}</p>
        )}
      </Card>
    </div>
  );
}

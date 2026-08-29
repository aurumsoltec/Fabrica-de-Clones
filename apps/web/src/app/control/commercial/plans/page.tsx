import { cookies } from 'next/headers';
import { Card, EmptyState, PaymentExtensionNotice, StatusChip, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { getSession } from '../../../../lib/session';
import { CreateSubscriptionForm, PaymentStatusForm } from './plan-forms';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface PlanView {
  id: string;
  code: string;
  name: string;
  minutesPerCycle: number | null;
  minimumBillableSeconds: number;
}

const SUBSCRIPTION_STATES = ['active', 'past_due', 'suspended', 'cancelled'] as const;
const SUBSCRIPTION_STATE_NOTE_KEY: Record<(typeof SUBSCRIPTION_STATES)[number], string> = {
  active: 'controlPlans.subscriptionStateActive',
  past_due: 'controlPlans.subscriptionStatePastDue',
  suspended: 'controlPlans.subscriptionStateSuspended',
  cancelled: 'controlPlans.subscriptionStateCancelled',
};

/**
 * P23.05 — `control-plans` (§33.4). `GET /control/plans` has no `state`
 * field (`draft`/`active`/`retired`, AC-1) in `planViewSchema` — every
 * returned plan is implicitly usable; this is disclosed rather than a
 * fabricated state column.
 */
export default async function ControlPlansPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const session = await getSession();

  let plans: PlanView[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: PlanView[] }>('GET', '/control/plans', { cookieHeader: cookieHdr });
    plans = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="object" title={translate('controlPlans.title')}>
        {loadError ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        ) : plans.length === 0 ? (
          <EmptyState kind="first-run" title={translate('controlPlans.emptyTitle')} body={translate('controlPlans.emptyBody')} primaryAction={null} />
        ) : (
          <div className="vyra-table-scroll">
            <table className="vyra-plan-table">
              <thead>
                <tr>
                  <th scope="col">{translate('controlPlans.title')}</th>
                  <th scope="col">{translate('controlPlans.entitlementColumn')}</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => (
                  <tr key={plan.id}>
                    <td>{plan.name} ({plan.code})</td>
                    <td>
                      {plan.minutesPerCycle === null
                        ? translate('controlPlans.customMinutes')
                        : translate('controlPlans.minutesPerCycle', undefined, { minutes: plan.minutesPerCycle })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card variant="panel" title={translate('controlPlans.impactTitle')}>
        <CreateSubscriptionForm plans={plans} actorLabel={session?.email ?? ''} />
      </Card>

      <Card variant="action" title={translate('controlPlans.paymentStatusTitle')}>
        <PaymentStatusForm />
      </Card>

      <Card variant="panel" title={translate('controlPlans.paymentExtensionTitle')}>
        <PaymentExtensionNotice />
      </Card>

      <Card variant="panel" title={translate('controlPlans.subscriptionStatesTitle')}>
        <ul className="vyra-subscription-state-legend">
          {SUBSCRIPTION_STATES.map((state) => (
            <li key={state}>
              <StatusChip vocabulary="subscription" state={state} />
              <span className="vyra-type-body-sm">{translate(SUBSCRIPTION_STATE_NOTE_KEY[state] as never)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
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

/**
 * P15.17 — plan catalogue and subscription/payment administration, binding
 * `GET /control/plans`, `POST /control/subscriptions`, `PATCH
 * /control/subscriptions/{id}/payment` (`api-contracts.md` §5). No screen
 * anywhere looks up a subscription by tenant (no such Control read route is
 * contracted) — the payment-status form takes the subscription id directly,
 * same as `control/tenancy/users`'s role form takes a user id directly for
 * the same reason (no list endpoint to select from).
 */
export default async function ControlPlansPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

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
        ) : (
          <ul className="vyra-plan-list">
            {plans.map((plan) => (
              <li key={plan.id} className="vyra-plan-row">
                <span className="vyra-type-body-md">{plan.name}</span>
                <span className="vyra-type-body-sm">{plan.code}</span>
                <span className="vyra-type-body-sm">
                  {plan.minutesPerCycle === null
                    ? translate('controlPlans.customMinutes')
                    : translate('controlPlans.minutesPerCycle', undefined, { minutes: plan.minutesPerCycle })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card variant="action" title={translate('controlPlans.createSubscriptionTitle')}>
        <CreateSubscriptionForm />
      </Card>
      <Card variant="action" title={translate('controlPlans.paymentStatusTitle')}>
        <PaymentStatusForm />
      </Card>
    </div>
  );
}

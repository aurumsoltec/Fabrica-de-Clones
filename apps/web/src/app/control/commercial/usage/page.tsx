import { cookies } from 'next/headers';
import { Card, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { UsageAdjustmentForm } from './adjustment-form';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface LedgerEntry {
  id: string;
  entryType: string;
  seconds: number;
  direction: string;
  reasonCode: string;
  createdAt: string;
}

interface UsageResponse {
  balance: { cycleId: string | null; entitlementSeconds: number | null; remainingSeconds: number | null };
  entries: LedgerEntry[];
  nextCursor: string | null;
}

/**
 * P15.17 — the usage ledger, binding `GET /control/usage?tenantId=&cycleId=`
 * and `POST /control/usage/adjustments` (`api-contracts.md` §5). `tenantId`
 * is required by the contract's own query signature — this screen renders a
 * balance/ledger only once one is supplied, same shape as `studio/overview`'s
 * documented need for a scope selector.
 */
export default async function ControlUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string; cycleId?: string }>;
}) {
  const params = await searchParams;
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let usage: UsageResponse | null = null;
  let loadError: string | null = null;
  if (params.tenantId) {
    const query = new URLSearchParams({ tenantId: params.tenantId });
    if (params.cycleId) query.set('cycleId', params.cycleId);
    try {
      const result = await apiCall<UsageResponse>('GET', `/control/usage?${query.toString()}`, {
        cookieHeader: cookieHdr,
      });
      usage = result.body;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

  return (
    <div>
      <Card variant="panel" title={translate('controlUsage.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TextInput name="tenantId" label={translate('controlUsage.tenantIdLabel')} defaultValue={params.tenantId ?? ''} required />
          <TextInput name="cycleId" label={translate('controlUsage.cycleIdLabel')} defaultValue={params.cycleId ?? ''} />
          <button type="submit" className="vyra-button vyra-button-secondary">
            {translate('contentTracking.applyFilter')}
          </button>
        </form>

        {loadError && (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        )}

        {usage && (
          <div>
            <p className="vyra-type-heading-md">
              {translate('controlUsage.balanceLabel', undefined, {
                remaining: usage.balance.remainingSeconds ?? 0,
                entitlement: usage.balance.entitlementSeconds ?? 0,
              })}
            </p>
            <ul className="vyra-ledger-list">
              {usage.entries.map((entry) => (
                <li key={entry.id} className="vyra-ledger-row">
                  <span className="vyra-type-body-sm">{entry.entryType}</span>
                  <span className="vyra-type-body-sm">{entry.direction}</span>
                  <span className="vyra-type-body-sm">{entry.seconds}s</span>
                  <span className="vyra-type-body-sm">{entry.reasonCode}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <Card variant="action" title={translate('controlUsage.adjustmentTitle')}>
        <UsageAdjustmentForm />
      </Card>
    </div>
  );
}

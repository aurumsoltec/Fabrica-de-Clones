import { cookies } from 'next/headers';
import { Card, Banner, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { RevenueForm } from '../usage/revenue-form';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface ProviderCostEntry {
  id: string;
  tenantId: string | null;
  provider: string;
  costType: string;
  amountMicros: string | null;
  currency: string;
  source: string;
  costUnavailableReason: string | null;
  recordedAt: string;
}

type ContributionView =
  | {
      available: true;
      cycleId: string;
      currency: string;
      revenueMicros: string;
      providerCostMicros: string;
      infrastructureCostMicros: string;
      contributionMicros: string;
      hasEstimatedCost: boolean;
    }
  | { available: false; cycleId: string; reason: 'no_revenue' | 'no_cost_data' | 'currency_mismatch' };

/**
 * P15.17 — AC-5 (raw provider cost, `GET /control/provider-costs`) and AC-4
 * (contribution) are both real now (ADR-0036's `contracted_revenue_*`
 * decision). GATE-COST01 — an unavailable cost renders its
 * `costUnavailableReason`, never a fabricated zero; `source` is always shown
 * alongside the amount so an estimated figure is never presented as
 * measured (RISK-14). Contribution is computed only when both an explicit
 * revenue figure and a complete, currency-matching provider-cost total exist
 * for the cycle (`GET /control/usage`'s `contribution` field) — otherwise
 * the screen shows the explicit reason, never a silent zero.
 */
export default async function ControlCostsPage({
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

  const query = new URLSearchParams();
  if (params.tenantId) query.set('tenantId', params.tenantId);

  let entries: ProviderCostEntry[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ProviderCostEntry[] }>('GET', `/control/provider-costs?${query.toString()}`, {
      cookieHeader: cookieHdr,
    });
    entries = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  let contribution: ContributionView | null = null;
  if (params.tenantId) {
    const usageQuery = new URLSearchParams({ tenantId: params.tenantId });
    if (params.cycleId) usageQuery.set('cycleId', params.cycleId);
    try {
      const result = await apiCall<{ contribution: ContributionView | null }>(
        'GET',
        `/control/usage?${usageQuery.toString()}`,
        { cookieHeader: cookieHdr },
      );
      contribution = result.body.contribution;
    } catch {
      contribution = null;
    }
  }

  return (
    <div>
      <Card variant="object" title={translate('controlCosts.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TextInput name="tenantId" label={translate('controlCosts.tenantIdLabel')} defaultValue={params.tenantId ?? ''} />
          <TextInput name="cycleId" label={translate('controlUsage.cycleIdLabel')} defaultValue={params.cycleId ?? ''} />
          <button type="submit" className="vyra-button vyra-button-secondary">
            {translate('contentTracking.applyFilter')}
          </button>
        </form>

        {contribution && (
          <div className="vyra-contribution-kpi">
            {contribution.available ? (
              <>
                <p className="vyra-type-heading-md">
                  {translate('controlCosts.contributionLabel', undefined, {
                    amount: (Number(contribution.contributionMicros) / 1_000_000).toFixed(2),
                    currency: contribution.currency,
                  })}
                </p>
                <p className="vyra-type-body-sm">
                  {translate('controlCosts.contributionBreakdown', undefined, {
                    revenue: (Number(contribution.revenueMicros) / 1_000_000).toFixed(2),
                    providerCost: (Number(contribution.providerCostMicros) / 1_000_000).toFixed(2),
                    infra: (Number(contribution.infrastructureCostMicros) / 1_000_000).toFixed(2),
                    currency: contribution.currency,
                  })}
                </p>
                {contribution.hasEstimatedCost && (
                  <Banner scope="page" tone="neutral" message={translate('controlCosts.contributionEstimated')} />
                )}
              </>
            ) : (
              <Banner
                scope="page"
                tone="warning"
                message={translate('controlCosts.contributionUnknown', undefined, { reason: contribution.reason })}
              />
            )}
          </div>
        )}

        {loadError ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        ) : entries.length === 0 ? (
          <p className="vyra-type-body-md">{translate('controlCosts.empty')}</p>
        ) : (
          <ul className="vyra-cost-list">
            {entries.map((entry) => (
              <li key={entry.id} className="vyra-cost-row">
                <span className="vyra-type-body-md">{entry.provider}</span>
                <span className="vyra-type-body-sm">{entry.costType}</span>
                <span className="vyra-type-body-sm">
                  {entry.amountMicros !== null
                    ? `${(Number(entry.amountMicros) / 1_000_000).toFixed(2)} ${entry.currency}`
                    : translate('controlCosts.unavailable', undefined, { reason: entry.costUnavailableReason ?? '' })}
                </span>
                <span className="vyra-type-body-sm">{entry.source}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card variant="action" title={translate('controlCosts.revenueTitle')}>
        <RevenueForm />
      </Card>
    </div>
  );
}

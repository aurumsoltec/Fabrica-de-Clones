import { cookies } from 'next/headers';
import { Card, Banner, TextInput, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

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

/**
 * P15.17 — degraded but real. AC-5 (raw provider cost, binding `GET
 * /control/provider-costs`, `api-contracts.md` §5) is fully wired:
 * GATE-COST01 — an unavailable cost renders its `costUnavailableReason`,
 * never a fabricated zero; `source` is always shown alongside the amount so
 * an estimated figure is never presented as measured (RISK-14).
 *
 * AC-4 — "contribution = revenue − provider cost − infrastructure
 * allocation from two separate ledgers" — is NOT computed: no revenue
 * figure exists anywhere in the schema (`plan` carries no price; no billing
 * amount is stored beyond `payment_status`), so there is nothing to
 * subtract cost from. Disclosed below rather than silently reduced to "cost
 * dashboard" under an unchanged title.
 */
export default async function ControlCostsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string }>;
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

  return (
    <Card variant="object" title={translate('controlCosts.title')}>
      <Banner scope="page" tone="warning" message={translate('controlCosts.contributionGap')} />
      <form method="get" className="vyra-content-filter-form">
        <TextInput name="tenantId" label={translate('controlCosts.tenantIdLabel')} defaultValue={params.tenantId ?? ''} />
        <button type="submit" className="vyra-button vyra-button-secondary">
          {translate('contentTracking.applyFilter')}
        </button>
      </form>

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
  );
}

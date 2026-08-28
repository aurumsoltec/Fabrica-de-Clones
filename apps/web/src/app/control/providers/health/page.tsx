import { cookies } from 'next/headers';
import { Banner, Card, ErrorClassBreakdown, GateConditionNotice, ProviderCard, translate, type ProviderSnapshot } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

/**
 * P23.08 — `control-providers` (§33.7). `provider_operational_snapshot`
 * (P15.18/P16.05) is a polled projection — this page never calls a provider
 * itself (FF-16). `ProviderCard`/`BalanceMeter`/`ErrorClassBreakdown`
 * (`@vyra/ui`) carry every disclosed gap (breaker state, error taxonomy,
 * affected-item count) honestly — see their own file header.
 */
export default async function ControlProvidersPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let rows: ProviderSnapshot[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ProviderSnapshot[] }>('GET', '/control/provider-health', {
      cookieHeader: cookieHdr,
    });
    rows = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <Card variant="panel" title={translate('controlProviders.title')}>
      {loadError ? (
        <div>
          <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
          <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
        </div>
      ) : rows.length === 0 ? (
        <p className="vyra-type-body-md">{translate('controlProviders.empty')}</p>
      ) : (
        <div className="vyra-provider-card-grid">
          {rows.map((row) => (
            <ProviderCard key={row.provider} snapshot={row} />
          ))}
        </div>
      )}

      {rows.some((r) => r.providerMode === 'live') && (
        <Banner scope="page" tone="neutral" message={translate('controlProviders.liveUnknownNote')} />
      )}

      <ErrorClassBreakdown />
      <p className="vyra-type-body-sm">{translate('controlProviders.affectedCountUnavailable')}</p>
      <GateConditionNotice gate="GATE-COST01" />
    </Card>
  );
}

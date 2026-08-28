import { cookies } from 'next/headers';
import { Card, Banner, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface ProviderOperationalSnapshot {
  provider: string;
  providerMode: 'mock' | 'live';
  status: string;
  observedAt: string;
  balanceMicros: string | null;
  balanceCurrency: string | null;
  balanceReason: string | null;
  capabilityNote: string;
}

/**
 * P15.18 — ADR-0036's generic `provider_operational_snapshot` projection.
 * `status` is derived from `PROVIDER_MODE` (never a fabricated 'healthy':
 * no per-vendor health-check capability exists yet, disclosed via
 * `capabilityNote`). `balance*` follows GATE-COST01: `null` always paired
 * with `balanceReason`, since none of the five provider adapters expose a
 * balance figure. The screen never calls a provider itself — both reads
 * are pure `provider_operational_snapshot` reads (`refreshProviderSnapshots`
 * runs once at API boot, `apps/api/src/main.ts`).
 */
export default async function ControlProvidersPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let rows: ProviderOperationalSnapshot[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ProviderOperationalSnapshot[] }>('GET', '/control/provider-health', {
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
        <ul className="vyra-provider-health-list">
          {rows.map((row) => (
            <li key={row.provider} className="vyra-provider-health-row">
              <span className="vyra-type-body-md">{translate('controlProviders.providerLabel')}: {row.provider}</span>
              <span className="vyra-type-body-sm">
                {translate('controlProviders.statusLabel', undefined, { status: row.status, mode: row.providerMode })}
              </span>
              <span className="vyra-type-body-sm">
                {translate('controlProviders.observedAtLabel', undefined, { observedAt: row.observedAt })}
              </span>
              <span className="vyra-type-body-sm">
                {row.balanceMicros !== null
                  ? translate('controlProviders.balanceKnown', undefined, {
                      amount: (Number(row.balanceMicros) / 1_000_000).toFixed(2),
                      currency: row.balanceCurrency ?? '',
                    })
                  : translate('controlProviders.balanceUnknown', undefined, { reason: row.balanceReason ?? '' })}
              </span>
              <span className="vyra-type-body-sm">
                {translate('controlProviders.capabilityNote', undefined, { note: row.capabilityNote })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.some((r) => r.providerMode === 'live') && (
        <Banner scope="page" tone="neutral" message={translate('controlProviders.liveUnknownNote')} />
      )}
    </Card>
  );
}

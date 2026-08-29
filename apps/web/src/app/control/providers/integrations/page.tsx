import { cookies } from 'next/headers';
import { Card, ConnectionRow, GateConditionNotice, ProviderCard, TextInput, translate, type ProviderSnapshot, type SocialConnectionRow } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface IntegrationsResponse {
  platform: ProviderSnapshot[];
  tenantSocialConnections: SocialConnectionRow[] | null;
}

/**
 * P23.08 — `control-integrations` (§33.8). `GET /control/integrations`
 * (ADR-0036) is the one route: `platform` (HeyGen/ElevenLabs/LLM, always
 * returned) and `tenantSocialConnections` (Instagram/Facebook/TikTok, only
 * once a `tenantId` is given) are never merged into one list (AC ownership
 * split). AC-7 — no token value anywhere: `SocialConnectionRow` has no
 * token field to render at all; `reconnect` has no Control mutation route
 * (disclosed rather than a dead button — the tenant itself initiates it in
 * Portal).
 */
export default async function ControlIntegrationsPage({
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

  let data: IntegrationsResponse | null = null;
  let loadError: string | null = null;
  try {
    const result = await apiCall<IntegrationsResponse>('GET', `/control/integrations?${query.toString()}`, {
      cookieHeader: cookieHdr,
    });
    data = result.body;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="panel" title={translate('controlIntegrations.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TextInput name="tenantId" label={translate('controlIntegrations.tenantIdLabel')} defaultValue={params.tenantId ?? ''} />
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
      </Card>

      {data && (
        <>
          {/* PLATFORM INTEGRATIONS — HeyGen, ElevenLabs, LLM providers. Never mixed with tenant ownership below. */}
          <Card variant="object" title={translate('controlIntegrations.platformSectionTitle')}>
            <div className="vyra-provider-card-grid">
              {data.platform.map((row) => (
                <ProviderCard key={row.provider} snapshot={row} />
              ))}
            </div>
            <GateConditionNotice gate="GATE-MT01" />
            <GateConditionNotice gate="GATE-MT02" />
            <GateConditionNotice gate="GATE-TT01" />
          </Card>

          {/* TENANT SOCIAL CONNECTIONS — Instagram, Facebook, TikTok. */}
          <Card variant="object" title={translate('controlIntegrations.tenantSectionTitle')}>
            {!params.tenantId ? (
              <p className="vyra-type-body-md">{translate('controlIntegrations.tenantSectionEmptyNoTenant')}</p>
            ) : data.tenantSocialConnections && data.tenantSocialConnections.length === 0 ? (
              <p className="vyra-type-body-md">{translate('controlIntegrations.tenantSectionEmpty')}</p>
            ) : (
              <div className="vyra-table-scroll">
                <table className="vyra-connection-table">
                  <thead>
                    <tr>
                      <th scope="col">{translate('controlIntegrations.tenantSectionTitle')}</th>
                      <th scope="col" />
                      <th scope="col" />
                      <th scope="col" />
                    </tr>
                  </thead>
                  <tbody>
                    {(data.tenantSocialConnections ?? []).map((conn) => (
                      <ConnectionRow key={conn.id} connection={conn} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="vyra-type-body-sm">{translate('controlIntegrations.reconnectUnavailable')}</p>
          </Card>
        </>
      )}
    </div>
  );
}

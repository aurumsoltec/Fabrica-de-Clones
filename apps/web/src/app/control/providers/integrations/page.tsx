import { cookies } from 'next/headers';
import { Card, Banner, TextInput, translate } from '@vyra/ui';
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

interface SocialConnectionView {
  id: string;
  platform: string;
  externalAccountRef: string;
  scopes: string[];
  status: string;
  tokenExpiresAt: string | null;
  healthCheckFailedReason: string | null;
  connectedAt: string;
}

interface IntegrationsResponse {
  platform: ProviderOperationalSnapshot[];
  tenantSocialConnections: SocialConnectionView[] | null;
}

/**
 * P15.19 — ADR-0036's `GET /control/integrations`. Two sections, never one
 * merged list: platform integrations (HeyGen/ElevenLabs/LLM,
 * `provider_operational_snapshot`) and, once a tenantId is given, that
 * tenant's own social connections (Instagram/Facebook/TikTok,
 * `social_connection`). Neither source ever renders a plaintext credential
 * — `social_connection` carries no plaintext column at all (FF-10).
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
          <Card variant="object" title={translate('controlIntegrations.platformSectionTitle')}>
            <ul className="vyra-provider-health-list">
              {data.platform.map((row) => (
                <li key={row.provider} className="vyra-provider-health-row">
                  <span className="vyra-type-body-md">{row.provider}</span>
                  <span className="vyra-type-body-sm">{row.status}</span>
                  <span className="vyra-type-body-sm">{row.providerMode}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card variant="object" title={translate('controlIntegrations.tenantSectionTitle')}>
            {!params.tenantId ? (
              <p className="vyra-type-body-md">{translate('controlIntegrations.tenantSectionEmptyNoTenant')}</p>
            ) : data.tenantSocialConnections && data.tenantSocialConnections.length === 0 ? (
              <p className="vyra-type-body-md">{translate('controlIntegrations.tenantSectionEmpty')}</p>
            ) : (
              <ul className="vyra-social-connection-list">
                {(data.tenantSocialConnections ?? []).map((conn) => (
                  <li key={conn.id} className="vyra-social-connection-row">
                    <span className="vyra-type-body-md">{conn.platform}</span>
                    <span className="vyra-type-body-sm">{conn.externalAccountRef}</span>
                    <span className="vyra-type-body-sm">{conn.status}</span>
                    <span className="vyra-type-body-sm">{conn.tokenExpiresAt ?? ''}</span>
                    {conn.healthCheckFailedReason && (
                      <Banner scope="page" tone="warning" message={conn.healthCheckFailedReason} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

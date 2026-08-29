import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import type { ConsentStatus, StudioCapability, StudioIdentityVersion } from '@vyra/contracts';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { IdentityVersionTimeline } from '../../../../components/identity-version-timeline';
import { ProvisionTwinForm } from './twin-form';

/** P15.22/FF-17 — mirrors `studio-twins`'s narrower role set (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioDigitalTwinView {
  id: string;
  status: string;
  engine: string;
  consentId: string;
  createdAt: string;
  capabilities: StudioCapability[] | null;
  revocationPropagationState: 'pending' | 'succeeded' | 'failed' | null;
}

/**
 * P22.09 — Digital Twin identity state (§32.8). `GET /studio/digital-
 * twins?tenantId=` (ADR-0037) closes P15.13's own "no list endpoint
 * exists" gap; provisioning below is the same real `POST .../provision` as
 * before, now disabled with the reason when the tenant has no active
 * consent (AC-4, FF-30). Revocation is `POST /control/consents/{id}/revoke`
 * (SUPER_ADMIN, MFA, Control > Governance > Security) — each row's own
 * `consentId` is shown here so an operator can find the right target there;
 * this OPERATIONS_MANAGER-scoped screen does not duplicate that control.
 */
export default async function StudioTwinsPage({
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
  const tenantId = resolveStudioTenantId(params.tenantId, await readStudioClientScope());
  const tenantOptions = await TenantOptions(cookieHdr);

  let twins: StudioDigitalTwinView[] = [];
  let consents: ConsentStatus[] = [];
  let identityVersions: StudioIdentityVersion[] = [];
  let loadError: string | null = null;
  if (tenantId) {
    try {
      const [twinsResult, consentsResult, versionsResult] = await Promise.all([
        apiCall<{ data: StudioDigitalTwinView[] }>('GET', `/studio/digital-twins?tenantId=${tenantId}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: ConsentStatus[] }>('GET', `/studio/consents?tenantId=${tenantId}`, { cookieHeader: cookieHdr }),
        apiCall<{ data: StudioIdentityVersion[] }>('GET', `/studio/identity-versions?tenantId=${tenantId}`, { cookieHeader: cookieHdr }),
      ]);
      twins = twinsResult.body.data;
      consents = consentsResult.body.data;
      identityVersions = versionsResult.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }
  const anyActiveConsent = consents.some((c) => c.active);

  return (
    <div>
      <Card variant="object" title={translate('studioTwins.title')}>
        <form method="get" className="vyra-content-filter-form">
          <TenantSelect options={tenantOptions} defaultValue={tenantId} />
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

        {!tenantId ? (
          <p className="vyra-type-body-md">{translate('studioRequests.selectTenant')}</p>
        ) : twins.length === 0 ? (
          <p className="vyra-type-body-md">{translate('studioTwins.empty')}</p>
        ) : (
          <ul className="vyra-identity-list">
            {twins.map((twin) => (
              <li key={twin.id} className="vyra-identity-row">
                <span className="vyra-type-mono-sm">{twin.status}</span>
                <span className="vyra-type-body-sm">{twin.engine}</span>
                <span className="vyra-type-mono-sm">{translate('studioTwins.consentIdLabel')}: {twin.consentId}</span>
                <span className="vyra-type-body-sm">{new Date(twin.createdAt).toLocaleDateString('pt-BR')}</span>
                {twin.revocationPropagationState && (
                  <span className="vyra-type-body-sm vyra-tone-warning">
                    {translate('studioTwins.revocationPropagationLabel', undefined, { state: twin.revocationPropagationState })}
                  </span>
                )}
                {twin.capabilities === null ? (
                  <span className="vyra-type-body-sm">{translate('studioTwins.capabilitiesUnresolved')}</span>
                ) : (
                  <ul className="vyra-capability-list">
                    {twin.capabilities.map((c) => (
                      <li key={c.name} className="vyra-type-mono-sm" data-supported={c.supported}>
                        {c.name}: {c.supported ? translate('studioTwins.capabilitySupported') : translate('studioTwins.capabilityUnsupported')}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card variant="action" title={translate('studioTwins.provisionTitle')}>
        <ProvisionTwinForm
          disabled={tenantId !== undefined && !anyActiveConsent}
          disabledReason={tenantId !== undefined && !anyActiveConsent ? translate('studioTwins.noActiveConsentReason') : undefined}
        />
      </Card>

      {tenantId && <IdentityVersionTimeline versions={identityVersions} />}
    </div>
  );
}

import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { TenantOptions, TenantSelect } from '../../../../components/tenant-picker';
import { resolveStudioTenantId } from '../../../../lib/studio-scope';
import { readStudioClientScope } from '../../../../lib/session';
import { ProvisionTwinForm } from './twin-form';

/** P15.22/FF-17 — mirrors `studio-twins`'s narrower role set (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

interface StudioDigitalTwinView {
  id: string;
  status: string;
  engine: string;
  consentId: string;
  createdAt: string;
}

/**
 * P22.09 — Digital Twin identity state (§32.8). `GET /studio/digital-
 * twins?tenantId=` (ADR-0037) closes P15.13's own "no list endpoint
 * exists" gap; provisioning below is the same real `POST .../provision`
 * as before. No revocation action exists (ADR-0037's "explicitly not
 * closed": no propagation service method to call safely yet) — disclosed,
 * never a fabricated button.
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
  let loadError: string | null = null;
  if (tenantId) {
    try {
      const result = await apiCall<{ data: StudioDigitalTwinView[] }>('GET', `/studio/digital-twins?tenantId=${tenantId}`, {
        cookieHeader: cookieHdr,
      });
      twins = result.body.data;
    } catch (err) {
      loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
    }
  }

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
                <span className="vyra-type-body-sm">{new Date(twin.createdAt).toLocaleDateString('pt-BR')}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card variant="action" title={translate('studioTwins.provisionTitle')}>
        <ProvisionTwinForm />
      </Card>
    </div>
  );
}

import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { CreateTenantForm, TenantStatusForm } from './tenant-forms';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface TenantView {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: string;
}

/**
 * P15.19 — real Control tenant management, binding `GET/POST
 * /control/tenants` and `PATCH /control/tenants/{id}/status`
 * (`api-contracts.md` §5). No status vocabulary table matches `tenant`'s
 * three-value lifecycle (`packages/ui`'s `STATUS_VOCABULARIES` has no
 * `tenant` entry) — rendered as plain text, the same choice
 * `twin/page.tsx` makes for voice-clone status.
 */
export default async function ControlTenantsPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let tenants: TenantView[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: TenantView[] }>('GET', '/control/tenants?limit=100', {
      cookieHeader: cookieHdr,
    });
    tenants = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="object" title={translate('controlTenants.title')}>
        {loadError ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        ) : tenants.length === 0 ? (
          <p className="vyra-type-body-md">{translate('controlTenants.empty')}</p>
        ) : (
          <ul className="vyra-tenant-list">
            {tenants.map((tenant) => (
              <li key={tenant.id} className="vyra-tenant-row">
                <span className="vyra-type-body-md">{tenant.name}</span>
                <span className="vyra-type-body-sm">{tenant.slug}</span>
                <span className="vyra-type-body-sm">{tenant.status}</span>
                <span className="vyra-type-body-sm">{tenant.id}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card variant="action" title={translate('controlTenants.createTitle')}>
        <CreateTenantForm />
      </Card>
      <Card variant="action" title={translate('controlTenants.statusTitle')}>
        <TenantStatusForm />
      </Card>
    </div>
  );
}

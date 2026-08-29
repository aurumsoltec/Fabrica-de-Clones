import { cookies } from 'next/headers';
import Link from 'next/link';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../lib/api';
import { errorPresentation } from '../../../lib/error-presentation';
import { SetAsScopeButton } from './set-as-scope-button';

/** P15.22/FF-17 — `GET /studio/tenants` is `ADMIN, OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-clients` entry). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'] };

interface StudioTenantView {
  id: string;
  name: string;
  slug: string;
  status: string;
}

/** P15.15 — client list, binding `GET /studio/tenants` (`api-contracts.md` §4). */
export default async function StudioClientsPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let tenants: StudioTenantView[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: StudioTenantView[] }>('GET', '/studio/tenants', { cookieHeader: cookieHdr });
    tenants = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <Card variant="object" title={translate('studioClients.title')}>
      {loadError ? (
        <div>
          <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
          <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
        </div>
      ) : tenants.length === 0 ? (
        <p className="vyra-type-body-md">{translate('studioClients.empty')}</p>
      ) : (
        <ul className="vyra-tenant-list">
          {tenants.map((tenant) => (
            <li key={tenant.id} className="vyra-tenant-row">
              <Link href={`/studio/clients/${tenant.id}`} className="vyra-type-body-md">
                {tenant.name}
              </Link>
              <span className="vyra-type-body-sm">{tenant.slug}</span>
              <span className="vyra-type-body-sm">{tenant.status}</span>
              <SetAsScopeButton tenantId={tenant.id} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

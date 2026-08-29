import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { getSession } from '../../../../lib/session';
import { TenantsGrid, type TenantRow } from './tenants-grid';
import { CreateTenantForm } from './tenant-forms';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

/**
 * P23.03 — `control-tenants` (§33.2). Detail (`Suspend`/`Reactivate`, tabs)
 * lives at `./[id]/page.tsx`; this is the grid + `Create tenant`.
 */
export default async function ControlTenantsPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const session = await getSession();

  let tenants: TenantRow[] = [];
  let status: 'ready' | 'empty' | 'error' = 'ready';
  let errorCode: string | null = null;
  try {
    const result = await apiCall<{ data: TenantRow[] }>('GET', '/control/tenants?limit=100', {
      cookieHeader: cookieHdr,
    });
    tenants = result.body.data;
    status = tenants.length === 0 ? 'empty' : 'ready';
  } catch (err) {
    errorCode = err instanceof ApiError ? err.problem.code : 'internal_error';
    status = 'error';
  }

  return (
    <div className="vyra-control-tenants">
      <Card variant="object" title={translate('controlTenants.title')}>
        {errorCode ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(errorCode)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(errorCode)?.nextAction}</p>
          </div>
        ) : (
          <TenantsGrid rows={tenants} status={status} />
        )}
      </Card>
      <Card variant="action" title={translate('controlTenants.createTitle')}>
        <CreateTenantForm actorLabel={session?.email ?? ''} />
      </Card>
    </div>
  );
}

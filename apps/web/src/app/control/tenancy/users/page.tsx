import { cookies } from 'next/headers';
import { Card, RoleMatrix, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { getSession } from '../../../../lib/session';
import { UsersGrid } from './users-grid';
import type { ControlUserRow } from './user-drawer';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

/**
 * P23.04 — `control-users` (§33.3). `GET /control/users` is `SUPER_ADMIN`
 * -only server-side; an `ADMIN` viewing this screen gets the real API
 * denial rendered by `errorPresentation`, not a client-side hidden screen
 * (C-14/FF-17).
 */
export default async function ControlUsersPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const session = await getSession();

  let users: ControlUserRow[] = [];
  let status: 'ready' | 'empty' | 'error' = 'ready';
  let errorCode: string | null = null;
  try {
    const result = await apiCall<{ data: ControlUserRow[] }>('GET', '/control/users?limit=100', { cookieHeader: cookieHdr });
    users = result.body.data;
    status = users.length === 0 ? 'empty' : 'ready';
  } catch (err) {
    errorCode = err instanceof ApiError ? err.problem.code : 'internal_error';
    status = 'error';
  }

  return (
    <div className="vyra-control-users">
      <Card variant="panel" title={translate('controlUsers.title')}>
        {errorCode ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(errorCode)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(errorCode)?.nextAction}</p>
          </div>
        ) : (
          <UsersGrid rows={users} status={status} actorLabel={session?.email ?? ''} actingUserId={session?.userId ?? ''} />
        )}
      </Card>
      <Card variant="panel" title={translate('controlUsers.roleMatrixTitle')}>
        <RoleMatrix />
      </Card>
    </div>
  );
}

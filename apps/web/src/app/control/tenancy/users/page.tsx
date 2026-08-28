import { cookies } from 'next/headers';
import { Card, translate } from '@vyra/ui';
import { apiCall, ApiError } from '../../../../lib/api';
import { errorPresentation } from '../../../../lib/error-presentation';
import { RoleForm } from './role-form';
import { RevokeForm } from './revoke-form';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

interface ControlUserView {
  id: string;
  email: string;
  internalRole: string;
  status: string;
  mfaEnrolled: boolean;
  createdAt: string;
}

/**
 * P15.19 — `GET /control/users?cursor=&limit=` (ADR-0036) is real: the
 * internal-staff roster `POST /control/users/{id}/roles` and `POST /control/
 * users/{id}/sessions/revoke` already act on, so an operator can pick a
 * target rather than needing to already know its id.
 */
export default async function ControlUsersPage() {
  const jar = await cookies();
  const cookieHdr = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  let users: ControlUserView[] = [];
  let loadError: string | null = null;
  try {
    const result = await apiCall<{ data: ControlUserView[] }>('GET', '/control/users', { cookieHeader: cookieHdr });
    users = result.body.data;
  } catch (err) {
    loadError = err instanceof ApiError ? err.problem.code : 'internal_error';
  }

  return (
    <div>
      <Card variant="panel" title={translate('controlUsers.title')}>
        {loadError ? (
          <div>
            <p className="vyra-type-body-md">{errorPresentation(loadError)?.message}</p>
            <p className="vyra-type-body-sm">{errorPresentation(loadError)?.nextAction}</p>
          </div>
        ) : users.length === 0 ? (
          <p className="vyra-type-body-md">{translate('controlUsers.empty')}</p>
        ) : (
          <ul className="vyra-control-user-list">
            {users.map((user) => (
              <li key={user.id} className="vyra-control-user-row">
                <span className="vyra-type-body-md">{user.email}</span>
                <span className="vyra-type-body-sm">{user.internalRole}</span>
                <span className="vyra-type-body-sm">{user.status}</span>
                <span className="vyra-type-body-sm">
                  {user.mfaEnrolled ? translate('controlUsers.mfaEnrolled') : translate('controlUsers.mfaNotEnrolled')}
                </span>
                <span className="vyra-type-body-sm">{user.id}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card variant="action" title={translate('controlUsers.changeRole')}>
        <RoleForm />
      </Card>
      <Card variant="action" title={translate('controlUsers.revokeSessions')}>
        <RevokeForm />
      </Card>
    </div>
  );
}

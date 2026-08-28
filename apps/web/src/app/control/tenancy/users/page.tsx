import { Card, Banner, translate } from '@vyra/ui';
import { RoleForm } from './role-form';
import { RevokeForm } from './revoke-form';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };


/**
 * P15.19 — degraded but real. No `GET /control/users` list endpoint exists
 * in apps/api (nor `GET /control/tenants` to scope a search by), so the
 * user list (FR-C02) is not built — role assignment and session revocation
 * (the two routes this session found genuinely implemented) are, requiring
 * the operator to already know the target user's id.
 */
export default function ControlUsersPage() {
  return (
    <div>
      <Card variant="panel" title={translate('controlUsers.title')}>
        <Banner scope="page" tone="warning" message={translate('controlUsers.listUnavailable')} />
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

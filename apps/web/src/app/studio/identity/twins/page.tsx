import { Card, translate } from '@vyra/ui';
import { ProvisionTwinForm } from './twin-form';

/** P15.22/FF-17 — `POST /studio/digital-twins/{id}/provision` is `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-twins` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

/**
 * P15.13 — Digital Twin provisioning, binding `POST /studio/digital-twins/
 * {id}/provision` (`api-contracts.md` §4). No list endpoint exists for
 * digital twins (only the provisioning action) — the operator supplies the
 * twin id directly, same "no list to select from" shape
 * `control/tenancy/users`'s role form already uses.
 */
export default function StudioTwinsPage() {
  return (
    <Card variant="action" title={translate('studioTwins.title')}>
      <ProvisionTwinForm />
    </Card>
  );
}

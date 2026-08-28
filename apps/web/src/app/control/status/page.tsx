import { Card, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };


/**
 * Control status landing — routing/authorization only (P15.02/P15.18/P15.19
 * data binding is not yet built). Exists so `/control` resolves to a real,
 * guarded page rather than a 404 while the tenant/provider-health screens
 * land.
 */
export default function ControlStatusPage() {
  return (
    <Card variant="panel" title={translate('control.statusTitle')}>
      <p className="vyra-type-body-md">{translate('control.statusComingSoon')}</p>
    </Card>
  );
}

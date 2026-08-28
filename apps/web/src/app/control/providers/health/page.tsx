import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

/**
 * P15.18 — degraded but real routing/authorization. `GET
 * /control/provider-health` and `GET /control/provider-balance`
 * (`api-contracts.md` §5) have no data source anywhere in this codebase: no
 * table, no repository, no worker that tracks a provider's health or
 * account balance. Building one is a new resource, which NG4 forbids —
 * materializing a contracted route only closes a gap when the domain layer
 * it would bind to already exists (P3-P14's modules), and none does here.
 */
export default function ControlProvidersPage() {
  return (
    <Card variant="panel" title={translate('controlProviders.title')}>
      <Banner scope="page" tone="warning" message={translate('controlProviders.unavailable')} />
    </Card>
  );
}

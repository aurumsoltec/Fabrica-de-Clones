import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.11 AC-5 — blocked, disclosed honestly. `PortalGovernanceController`
 * exposes only `POST /consents/{id}/revoke`; there is no `GET` anywhere
 * (Portal, Studio or Control) that returns a consent record's scope,
 * prohibited uses, validity or version, and no route to capture (create)
 * one from the Portal side either. Building either would be a new API
 * resource, out of P15's boundary (NG4) and a consent-semantics decision —
 * this screen states the gap rather than fabricating a record to display.
 */
export default function ConsentPage() {
  return (
    <Card variant="panel" title={translate('consent.title')}>
      <Banner scope="page" tone="warning" message={translate('consent.unavailable')} />
    </Card>
  );
}

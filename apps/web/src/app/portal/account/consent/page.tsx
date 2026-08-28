import { Card, Banner, translate } from '@vyra/ui';
import { RevokeOwnConsentForm } from './revoke-consent-form';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.11 AC-5 — degraded but real. `PortalGovernanceController` exposes
 * only `POST /consents/{id}/revoke` (wired below, identity-owner-only,
 * server-checked); there is no `GET` anywhere (Portal, Studio or Control)
 * that returns a consent record's scope, prohibited uses, validity or
 * version, and no route to capture (create) one from the Portal side
 * either. Building either would be a new API resource, out of P15's
 * boundary (NG4) and a consent-semantics decision — that half of the gap is
 * disclosed rather than fabricated; the real, contracted revoke action is
 * not withheld just because the read side is missing.
 */
export default function ConsentPage() {
  return (
    <div>
      <Card variant="panel" title={translate('consent.title')}>
        <Banner scope="page" tone="warning" message={translate('consent.unavailable')} />
      </Card>
      <Card variant="action" title={translate('consent.revokeTitle')}>
        <RevokeOwnConsentForm />
      </Card>
    </div>
  );
}

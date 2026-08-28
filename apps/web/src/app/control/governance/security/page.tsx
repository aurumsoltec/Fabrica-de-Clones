import { Card, translate } from '@vyra/ui';
import { RevokeConsentForm } from './revoke-consent-form';

/** P15.22/FF-17 — RISK-11: SUPER_ADMIN-only, mirrors `control-security`'s manifest entry. */
export const routeGuard = { access: 'authenticated', roles: ['SUPER_ADMIN'] };


/**
 * P15.19 — Governance/Security. RISK-11's SUPER_ADMIN-only route
 * (`control-security` in the manifest, roles: ['SUPER_ADMIN']). Only
 * consent revocation (`POST /control/consents/{id}/revoke`) is real; the
 * status view (auth failures, lockouts, denials, secret findings —
 * observability.md §5) is explicitly out of this story's scope (P15.19's
 * own "Out of scope": "Operational dashboards themselves (P16.08)").
 */
export default function ControlSecurityPage() {
  return (
    <Card variant="action" title={translate('controlSecurity.title')}>
      <RevokeConsentForm />
    </Card>
  );
}

import { Card, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };


/**
 * Control status landing (P15.19 AC-4). `tenancy`/`commercial`/`governance`
 * (audit) now bind real data (`control-tenants`, `control-plans`, `control-
 * usage`, `control-costs`, `control-audit`) — this page stays a landing
 * stub for one reason: no route in `api-contracts.md` exposes an
 * observability/security summary (auth failures, lockouts, authorization
 * denials, secret findings) at all. `audit_record` itself records only one
 * matching action (`account_locked`, `login.service.ts`) — login failures,
 * authorization denials and secret-scan findings live in structured logs,
 * not the audit trail, with no HTTP surface contracted over them. Genuine
 * contract silence, not an implementation gap this session can close.
 */
export default function ControlStatusPage() {
  return (
    <Card variant="panel" title={translate('control.statusTitle')}>
      <p className="vyra-type-body-md">{translate('control.statusComingSoon')}</p>
    </Card>
  );
}

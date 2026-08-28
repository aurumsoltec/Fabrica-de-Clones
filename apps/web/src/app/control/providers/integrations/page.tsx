import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };

/**
 * P15.19 — degraded but real routing/authorization. No route in
 * `api-contracts.md` covers platform-integration (SUPER_ADMIN-owned
 * provider credential) administration at all — `§5`'s Control table lists
 * tenants, plans, usage, costs, provider health/balance and audit, nothing
 * for integrations. This is a genuine contract silence, not an
 * implementation gap P15 is authorized to close (NG4 stop condition:
 * "api-contracts.md doesn't define the behavior").
 */
export default function ControlIntegrationsPage() {
  return (
    <Card variant="panel" title={translate('controlIntegrations.title')}>
      <Banner scope="page" tone="warning" message={translate('controlIntegrations.unavailable')} />
    </Card>
  );
}

import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

/**
 * P15.16 — degraded but real routing/authorization. `GET /performance`
 * (`api-contracts.md` §3.5) is `portal_user`-only, tenant-derived from the
 * session — §4 defines no cross-tenant Studio performance route. Genuine
 * contract silence.
 */
export default function StudioPerformancePage() {
  return (
    <Card variant="panel" title={translate('studioPerformance.title')}>
      <Banner scope="page" tone="warning" message={translate('studioPerformance.unavailable')} />
    </Card>
  );
}

import { Card, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};


/**
 * Studio operations overview — routing/authorization only (P15.02/P15.13
 * data binding is not yet built). Real Studio reads are tenant-scoped
 * (`GET /studio/content-items?tenantId=`), which needs the client-scope
 * selector this screen's full story introduces; this stub exists so
 * `/studio` resolves to a real, guarded page rather than a 404 while that
 * lands.
 */
export default function StudioOverviewPage() {
  return (
    <Card variant="panel" title={translate('studio.overviewTitle')}>
      <p className="vyra-type-body-md">{translate('studio.overviewComingSoon')}</p>
    </Card>
  );
}

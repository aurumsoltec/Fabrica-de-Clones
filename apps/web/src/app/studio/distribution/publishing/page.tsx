import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

/**
 * P15.16 — degraded but real routing/authorization. No Studio publishing-
 * status route is contracted in `api-contracts.md` §4 — `scheduled_
 * publication` state is only readable through the Portal's own tenant-
 * scoped `GET /calendar`. Genuine contract silence.
 */
export default function StudioPublishingPage() {
  return (
    <Card variant="panel" title={translate('studioPublishing.title')}>
      <Banner scope="page" tone="warning" message={translate('studioPublishing.unavailable')} />
    </Card>
  );
}

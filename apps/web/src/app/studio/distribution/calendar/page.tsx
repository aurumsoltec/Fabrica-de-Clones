import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};

/**
 * P15.16 — degraded but real routing/authorization. `GET /calendar`
 * (`api-contracts.md` §3.5) is `portal_user`-only and derives its tenant
 * from the session — §4 (Studio) defines no cross-tenant or explicit-
 * tenantId calendar route at all. Genuine contract silence.
 */
export default function StudioCalendarPage() {
  return (
    <Card variant="panel" title={translate('studioCalendar.title')}>
      <Banner scope="page" tone="warning" message={translate('studioCalendar.unavailable')} />
    </Card>
  );
}

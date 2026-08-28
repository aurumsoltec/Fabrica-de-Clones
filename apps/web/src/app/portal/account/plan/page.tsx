import { Card, Banner, translate } from '@vyra/ui';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };


/**
 * P15.11 AC-1/AC-2/AC-3 — blocked. See `plan.unavailable`'s i18n string for
 * the exact gap. Not a placeholder for lack of effort: the backend routes
 * this screen would bind to are genuinely absent from `apps/api`.
 */
export default function PlanPage() {
  return (
    <Card variant="panel" title={translate('plan.title')}>
      <Banner scope="page" tone="warning" message={translate('plan.unavailable')} />
    </Card>
  );
}

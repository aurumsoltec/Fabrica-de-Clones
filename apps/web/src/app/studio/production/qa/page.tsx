import { Card, Banner, translate } from '@vyra/ui';
import { QaForm } from './qa-form';

/** P15.22/FF-17 — mirrors `studio-qa`'s narrower role set (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['QA_REVIEWER', 'ADMIN', 'SUPER_ADMIN'] };


/**
 * P15.14 — degraded but real. AC-1 (a queue rendering oldest-item age) is
 * not built: no endpoint anywhere lists items awaiting QA across tenants
 * (`GET /studio/content-items?tenantId=`, `api-contracts.md` §4, is
 * contracted but not implemented). The verdict submission itself
 * (AC-2/AC-3/AC-4) is real and wired to the actual T13/T14 route — a
 * reviewer who already knows a content item's id and tenant (from an
 * external alert channel, until the queue exists) can still record a real
 * verdict.
 */
export default function StudioQaPage() {
  return (
    <Card variant="panel" title={translate('studioQa.title')}>
      <Banner scope="page" tone="warning" message={translate('studioQa.queueUnavailable')} />
      <QaForm />
    </Card>
  );
}

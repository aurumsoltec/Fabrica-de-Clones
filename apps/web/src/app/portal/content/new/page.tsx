import { cookies } from 'next/headers';
import { translate } from '@vyra/ui';
import { ContentRequestForm } from './content-request-form';
import { getGenerationGuardState } from '../../../../lib/generation-guard';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/**
 * P15.05/P21.04 AC-4/P21.10 AC-4/EX-P21-06 — the guard is checked before the
 * form ever renders its submit control, not discovered after a failed
 * submit: a revoked twin, an exhausted entitlement or a suspended
 * subscription each disable `Submit request` with the reason and — where a
 * Portal screen exists for it — a link.
 */
export default async function NewContentRequestPage() {
  const cookieHdr = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const guard = await getGenerationGuardState(cookieHdr);

  return (
    <main>
      <h2 className="vyra-type-heading-lg">{translate('contentRequest.pageTitle')}</h2>
      <ContentRequestForm blockedReason={guard.blockedReason} />
    </main>
  );
}

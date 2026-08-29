import { cookies } from 'next/headers';
import { ContentRequestForm } from './content-request-form';
import { RequestComposer } from './request-composer';
import { getGenerationGuardState } from '../../../../lib/generation-guard';
import { apiCall, ApiError } from '../../../../lib/api';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

interface SocialConnectionRow {
  platform: string;
  status: string;
}

/**
 * P15.05/P21.04 AC-4/P21.10 AC-4/EX-P21-06 — the guard is checked before the
 * form ever renders its submit control, not discovered after a failed
 * submit. AC-3 — connected channels are read here (`GET
 * /social-connections`) and passed down, so the composer never guesses at
 * what is connected.
 */
export default async function NewContentRequestPage() {
  const cookieHdr = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const [guard, connectedChannels] = await Promise.all([
    getGenerationGuardState(cookieHdr),
    apiCall<{ data: SocialConnectionRow[] }>('GET', '/social-connections', { cookieHeader: cookieHdr })
      .then((r) => r.body.data.filter((c) => c.status !== 'revoked').map((c) => c.platform))
      .catch((err) => {
        if (err instanceof ApiError) return [];
        throw err;
      }),
  ]);

  return (
    <RequestComposer>
      <ContentRequestForm blockedReason={guard.blockedReason} connectedChannels={connectedChannels} />
    </RequestComposer>
  );
}

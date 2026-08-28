import { Card, translate } from '@vyra/ui';
import { VerifyStartVoiceCloneForm } from './voice-form';

/** P15.22/FF-17 — `POST /studio/voice-clones/{id}/verify-start` is `OPERATIONS_MANAGER`-only server-side (`packages/ui/src/shell/route-manifest.ts`'s narrower `studio-voices` entry). */
export const routeGuard = { access: 'authenticated', roles: ['OPERATIONS_MANAGER', 'ADMIN', 'SUPER_ADMIN'] };

/**
 * P15.13 — voice clone verification start, binding `POST /studio/voice-
 * clones/{id}/verify-start` (`api-contracts.md` §4). No list endpoint
 * exists for voice clones — same "no list to select from" shape
 * `studio-twins` uses.
 */
export default function StudioVoicesPage() {
  return (
    <Card variant="action" title={translate('studioVoices.title')}>
      <VerifyStartVoiceCloneForm />
    </Card>
  );
}

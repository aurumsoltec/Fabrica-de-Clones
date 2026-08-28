import { Card, translate } from '@vyra/ui';
import { listOwnSessions } from '../../../actions/session-actions';
import { SessionList } from './session-list';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/**
 * Profile and security (`portal-profile` in the manifest) — the one Portal
 * nav item this session had not yet built. Real binding to
 * `GET /auth/sessions` / `DELETE /auth/sessions/{id}` (P15.03 AC-4: no
 * credential, MFA secret or session token rendered — only session metadata).
 */
export default async function ProfilePage() {
  const sessions = await listOwnSessions();

  return (
    <Card variant="object" title={translate('profile.title')}>
      <SessionList sessions={sessions} />
    </Card>
  );
}

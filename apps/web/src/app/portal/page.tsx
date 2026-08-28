import { redirect } from 'next/navigation';

/** P15.22/FF-17 — mirrors `PORTAL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['portal_user', 'identity_owner'] };

/** `/portal` itself is not a screen — the first Overview item is (P15.02/§2.2). */
export default function PortalIndex() {
  redirect('/portal/dashboard');
}

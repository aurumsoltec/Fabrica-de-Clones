import { redirect } from 'next/navigation';

/** P15.22/FF-17 — mirrors `CONTROL_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = { access: 'authenticated', roles: ['ADMIN', 'SUPER_ADMIN'] };


/** `/control` itself is not a screen — the first Status item is (P15.02/§2.4). */
export default function ControlIndex() {
  redirect('/control/status');
}

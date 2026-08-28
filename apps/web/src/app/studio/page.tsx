import { redirect } from 'next/navigation';

/** P15.22/FF-17 — mirrors `STUDIO_ROLES` (`packages/ui/src/shell/route-manifest.ts`). */
export const routeGuard = {
  access: 'authenticated',
  roles: ['OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN'],
};


/** `/studio` itself is not a screen — the first Operations item is (P15.02/§2.3). */
export default function StudioIndex() {
  redirect('/studio/overview');
}

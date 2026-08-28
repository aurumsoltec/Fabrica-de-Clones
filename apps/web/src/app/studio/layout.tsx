import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { STUDIO_IA, type RouteManifestEntry } from '@vyra/ui';
import { getSession, readInitialTheme } from '../../lib/session';
import { SurfaceShell } from '../../components/surface-shell';

const STUDIO_SURFACE_ROLES = new Set([
  'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER', 'ADMIN', 'SUPER_ADMIN',
]);

/** Studio route-group layout (P15.02) — mirrors `portal/layout.tsx`; see its comment. */
export default async function StudioLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!STUDIO_SURFACE_ROLES.has(session.role)) redirect('/');

  const manifest: RouteManifestEntry[] = STUDIO_IA.filter((entry) => entry.roles?.includes(session.role));
  const initialTheme = await readInitialTheme();

  return (
    <SurfaceShell
      surface="studio"
      manifest={manifest}
      userName={session.email}
      profileHref="/studio/overview"
      initialTheme={initialTheme}
    >
      {children}
    </SurfaceShell>
  );
}

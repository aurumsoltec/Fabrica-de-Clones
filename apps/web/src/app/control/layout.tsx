import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { CONTROL_IA, type RouteManifestEntry } from '@vyra/ui';
import { getSession, readInitialTheme } from '../../lib/session';
import { SurfaceShell } from '../../components/surface-shell';

/** Control route-group layout (P15.02) — mirrors `portal/layout.tsx`; see its comment. */
export default async function ControlLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.role !== 'ADMIN' && session.role !== 'SUPER_ADMIN') redirect('/');

  const manifest: RouteManifestEntry[] = CONTROL_IA.filter((entry) => entry.roles?.includes(session.role));
  const initialTheme = await readInitialTheme();

  return (
    <SurfaceShell
      surface="control"
      manifest={manifest}
      userName={session.email}
      profileHref="/control/status"
      initialTheme={initialTheme}
    >
      {children}
    </SurfaceShell>
  );
}

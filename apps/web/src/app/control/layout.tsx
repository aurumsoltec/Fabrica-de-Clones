import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { CONTROL_IA, CONTROL_ROLES, MfaReassertionProvider, type RouteManifestEntry } from '@vyra/ui';
import { getSession, readInitialTheme } from '../../lib/session';
import { SurfaceShell } from '../../components/surface-shell';

/**
 * Control route-group layout (P15.02) — mirrors `portal/layout.tsx`; see its
 * comment. P23.01 AC-2/AC-3 — `MfaReassertionProvider` wraps every Control
 * route exactly once here, so the re-assertion window is shared across the
 * whole surface rather than reset per screen.
 */
export default async function ControlLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!CONTROL_ROLES.includes(session.role)) redirect('/');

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
      <MfaReassertionProvider>{children}</MfaReassertionProvider>
    </SurfaceShell>
  );
}

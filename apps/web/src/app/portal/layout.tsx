import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { PORTAL_IA, type RouteManifestEntry } from '@vyra/ui';
import { getSession, readInitialTheme } from '../../lib/session';
import { SurfaceShell } from '../../components/surface-shell';

/**
 * Portal route-group layout (P15.02). `middleware.ts` has already denied a
 * non-Portal role reaching anything under `/portal` — this still resolves
 * its own session (defense in depth, C-14) rather than trusting that a
 * request reaching here was necessarily checked, and filters the manifest
 * to what this specific session may see (`portal-twin`/`portal-consent` are
 * `identity_owner`-only even within Portal).
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.role !== 'portal_user' && session.role !== 'identity_owner') redirect('/');

  const manifest: RouteManifestEntry[] = PORTAL_IA.filter((entry) => entry.roles?.includes(session.role));
  const initialTheme = await readInitialTheme();

  return (
    <SurfaceShell
      surface="portal"
      manifest={manifest}
      userName={session.email}
      profileHref="/portal/account/profile"
      initialTheme={initialTheme}
    >
      {children}
    </SurfaceShell>
  );
}

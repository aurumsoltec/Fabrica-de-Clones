import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { STUDIO_IA, STUDIO_ROLES, type RouteManifestEntry } from '@vyra/ui';
import { getSession, readInitialTheme, readStudioClientScope } from '../../lib/session';
import { SurfaceShell } from '../../components/surface-shell';
import { TenantOptions } from '../../components/tenant-picker';

/** Studio route-group layout (P15.02) — mirrors `portal/layout.tsx`; see its comment. */
export default async function StudioLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!STUDIO_ROLES.includes(session.role)) redirect('/');

  const manifest: RouteManifestEntry[] = STUDIO_IA.filter((entry) => entry.roles?.includes(session.role));
  const initialTheme = await readInitialTheme();

  // P22.01 AC-1/AC-2 — the persistent client-scope selector's options and its
  // server-resolved current value (cookie fallback for a URL with no
  // explicit `tenantId` yet).
  const jar = await cookies();
  const cookieHeader = jar.getAll().map((c) => `${c.name}=${c.value}`).join('; ');
  const [tenantOptions, cookieTenantId] = await Promise.all([TenantOptions(cookieHeader), readStudioClientScope()]);

  return (
    <SurfaceShell
      surface="studio"
      manifest={manifest}
      userName={session.email}
      profileHref="/studio/overview"
      initialTheme={initialTheme}
      studioClientScope={{ options: tenantOptions, initialTenantId: cookieTenantId }}
    >
      {children}
    </SurfaceShell>
  );
}

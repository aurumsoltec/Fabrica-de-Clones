/**
 * P22.01 AC-2 — the single source of "which Studio L1 sections are
 * client-scoped". `SurfaceShell` uses this to disable rail items with a
 * reason (AC-3) and to fold the scope into their `href`; each client-scoped
 * page uses `resolveStudioTenantId` so a screen reached without an explicit
 * `?tenantId=` (e.g. a bookmark, or the bottom of a browser-back stack)
 * still resolves to the operator's last-selected client instead of silently
 * landing unscoped (AC-2's "impossible to lose").
 *
 * Distribution and Performance are deliberately absent: PX §32.0 fixes them
 * as cross-tenant by default, scoping down only on demand from an in-screen
 * control, never from the global rail gate.
 */
export const STUDIO_CLIENT_SCOPED_L1 = ['Production', 'Knowledge', 'Identity'] as const;
export type StudioClientScopedL1 = (typeof STUDIO_CLIENT_SCOPED_L1)[number];

export function isStudioClientScopedL1(l1: string): l1 is StudioClientScopedL1 {
  return (STUDIO_CLIENT_SCOPED_L1 as readonly string[]).includes(l1);
}

/** The URL always wins over the persisted cookie — AC-2's "reflected in the URL". */
export function resolveStudioTenantId(
  searchParamTenantId: string | undefined,
  cookieTenantId: string | undefined,
): string | undefined {
  return searchParamTenantId || cookieTenantId || undefined;
}

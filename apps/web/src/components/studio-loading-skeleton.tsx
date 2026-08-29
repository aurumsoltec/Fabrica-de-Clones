import { Skeleton } from '@vyra/ui';

/**
 * P24.07/§34 C-06 — the Studio "loading" state (§18.1's sanctioned skeleton
 * treatment, never a full-page spinner), mirroring `ControlLoadingSkeleton`
 * (P23.09 AC-6). Used by every Studio route's `loading.tsx` — the Next.js
 * App Router convention for a real, streamed loading state while the Server
 * Component page fetches. P22.11 proved routeGuard/error/empty coverage for
 * every Studio screen but never checked loading; this closes that gap.
 */
export function StudioLoadingSkeleton() {
  return (
    <Skeleton loading>
      <div className="vyra-studio-loading-placeholder" aria-hidden="true" style={{ height: 320 }} />
    </Skeleton>
  );
}

import { Skeleton } from '@vyra/ui';

/**
 * P23.09 AC-6 — the Control "loading" state (§18.1's sanctioned skeleton
 * treatment, never a full-page spinner). Used by every Control route's
 * `loading.tsx` — the Next.js App Router convention for a real, streamed
 * loading state while the Server Component page fetches.
 */
export function ControlLoadingSkeleton() {
  return (
    <Skeleton loading>
      <div className="vyra-control-loading-placeholder" aria-hidden="true" style={{ height: 320 }} />
    </Skeleton>
  );
}

'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Overlay, useShellBreakpoint } from '@vyra/ui';

/**
 * §31.6 — "drawer + deep-linkable page": `/portal/content/[id]` is the real,
 * shareable URL (`notFound()` on a cross-tenant id, same as before); this
 * wrapper gives it the drawer *presentation* the blueprint asks for — 640 at
 * `≥ lg`, 480 at `md`, bottom sheet below — the same "open for the route's
 * lifetime, close navigates back" pattern `P21.04`'s `RequestComposer` uses.
 */
export function ItemDetailOverlay({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();
  const breakpoint = useShellBreakpoint();
  const close = () => router.push('/portal/content');

  const kind = breakpoint === 'xs' || breakpoint === 'sm' ? 'bottom-sheet' : 'drawer';
  const size = breakpoint === 'md' ? 'sm' : 'md';

  return (
    <Overlay kind={kind} open size={size} title={title} onClose={close}>
      {children}
    </Overlay>
  );
}

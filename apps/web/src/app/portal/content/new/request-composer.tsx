'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Overlay, translate, useShellBreakpoint } from '@vyra/ui';

/**
 * P21.04 AC-1 — 640px drawer at `≥ md`, full page below. `/portal/content/new`
 * is a real, deep-linkable route (not an intercepted route over `/portal/
 * content`), so this wrapper renders "open" for the lifetime of the route
 * and `onClose`/the mobile back action both navigate to `/portal/content` —
 * closing the drawer and leaving the screen are the same action here.
 */
export function RequestComposer({ children }: { children: ReactNode }) {
  const router = useRouter();
  const breakpoint = useShellBreakpoint();
  const close = () => router.push('/portal/content');

  if (breakpoint === 'xs' || breakpoint === 'sm') {
    return (
      <main className="vyra-content-request-page">
        <button type="button" className="vyra-button vyra-button-ghost" onClick={close}>
          {translate('common.close')}
        </button>
        <h1 className="vyra-type-heading-lg">{translate('contentRequest.pageTitle')}</h1>
        {children}
      </main>
    );
  }

  return (
    <Overlay kind="drawer" open size="md" title={translate('contentRequest.pageTitle')} onClose={close}>
      {children}
    </Overlay>
  );
}

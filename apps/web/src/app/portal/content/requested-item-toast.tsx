'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useToasts, translate } from '@vyra/ui';

/**
 * P21.04 AC-6 — "the screen already shows the outcome; the toast is a
 * convenience" (§17.2): fires once on mount, then strips `?requested=` from
 * the URL so a refresh of this page never re-fires it. The pipeline board's
 * own one-shot highlight (`P21.05`) is the actual outcome; this is only the
 * non-load-bearing convenience layered on top.
 */
export function RequestedItemToast({ itemId }: { itemId: string }) {
  const { push } = useToasts();
  const router = useRouter();
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    push({
      tone: 'success',
      message: translate('contentRequest.requestedToastMessage'),
      action: { kind: 'link', label: translate('contentRequest.requestedToastAction'), onAction: () => router.push(`/portal/content/${itemId}`) },
    });
    router.replace('/portal/content');
  }, [itemId, push, router]);

  return null;
}

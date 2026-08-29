'use client';

import { useRef, useState, type ReactNode } from 'react';
import { translate } from '@vyra/ui';

const SCROLL_END_THRESHOLD_PX = 8;

/**
 * §30.3 `ScopeReader` — "the confirm control enables only after the scope
 * region has been scrolled to its end" (AC-6). A render-prop rather than a
 * fixed layout, so a caller decides what "the confirm control" actually is
 * (a grant button where one exists, or nothing at all where it does not —
 * see `portal/account/consent/page.tsx`'s own comment on the missing
 * Portal-side grant route).
 */
export function ScopeReader({
  allowedUses,
  prohibitedUses,
  children,
}: {
  allowedUses: readonly string[];
  prohibitedUses: readonly string[];
  children: (state: { reachedEnd: boolean }) => ReactNode;
}) {
  const [reachedEnd, setReachedEnd] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= SCROLL_END_THRESHOLD_PX) setReachedEnd(true);
  };

  return (
    <div>
      <div
        ref={ref}
        onScroll={onScroll}
        className="vyra-scope-reader"
        data-reached-end={reachedEnd || undefined}
        tabIndex={0}
        role="region"
        aria-label={translate('consent.scopeReaderLabel')}
        style={{ maxHeight: 240, overflowY: 'auto' }}
      >
        <p className="vyra-type-label-sm">{translate('consent.allowedUsesLabel', undefined, { uses: allowedUses.join(', ') })}</p>
        {prohibitedUses.length > 0 && (
          <p className="vyra-type-label-sm">{translate('consent.prohibitedUsesLabel', undefined, { uses: prohibitedUses.join(', ') })}</p>
        )}
      </div>
      {!reachedEnd && <p className="vyra-type-body-sm">{translate('consent.scrollToEndHint')}</p>}
      {children({ reachedEnd })}
    </div>
  );
}

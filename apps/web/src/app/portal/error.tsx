'use client';

import { useEffect } from 'react';
import { ErrorState, translate } from '@vyra/ui';

/**
 * §31.17 `portal-error` — the 5xx/offline case. Next.js requires this file
 * to be a Client Component (`error.tsx` convention) and hands it the
 * thrown error plus a `reset()` retry. `error.message` is never rendered —
 * only the stable presentation `ErrorState` derives internally from a
 * `code`, so an unhandled exception's raw message can never leak
 * provider/vendor text onto the screen (`FF-20`).
 */
export default function PortalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Errors reaching a user are counted as a metric (§20.3 rule 6) —
    // client-side observability wiring is out of this story's scope
    // (no client-side telemetry sink exists in this codebase yet).
  }, []);

  return (
    <div className="vyra-page-error">
      <ErrorState scope="page" code="internal_error" onRetry={reset} />
      <p className="vyra-type-body-sm">{translate('pageError.nothingLost')}</p>
    </div>
  );
}

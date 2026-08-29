'use client';

import { useState, useTransition } from 'react';
import { Banner, Button } from '@vyra/ui';
import { startSocialConnectionAction } from '../app/actions/onboarding-actions';
import { errorPresentation } from '../lib/error-presentation';

/**
 * A plain button + `useTransition` (the same pattern
 * `content/[id]/cancel-button.tsx` uses), not a `<form action={...}>`: this
 * component is composed inside other forms (`P21.04`'s content-request
 * composer nests it in the "connect more channels" block), and a `<form>`
 * cannot be a descendant of another `<form>` — the DOM (and React 19's own
 * hydration warning) forbids it.
 */
export function ConnectChannelButton({ platform, label }: { platform: string; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const presentation = errorPresentation(error);

  return (
    <div className="vyra-connect-channel-button">
      {presentation && <Banner scope="region" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      <Button
        type="button"
        variant="secondary"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await startSocialConnectionAction(platform);
            if (result.error) setError(result.error);
          })
        }
      >
        {label}
      </Button>
    </div>
  );
}

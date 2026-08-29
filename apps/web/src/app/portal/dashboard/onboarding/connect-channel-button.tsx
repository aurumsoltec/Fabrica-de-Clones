'use client';

import { useActionState } from 'react';
import { Banner, Button } from '@vyra/ui';
import { startSocialConnectionAction, type FormActionState } from '../../../actions/onboarding-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/**
 * `useActionState` here (rather than a bare `<form action={...}>`) so a
 * failed OAuth start — the API being unreachable, the platform rejecting the
 * session — renders the real error instead of an unhandled exception; the
 * success path still ends in `startSocialConnectionAction`'s own
 * `redirect()`, which this component never has to special-case.
 */
export function ConnectChannelButton({ platform, label }: { platform: string; label: string }) {
  const [state, dispatch, pending] = useActionState(async () => startSocialConnectionAction(platform), INITIAL_STATE);
  const presentation = errorPresentation(state.error);

  return (
    <form action={dispatch}>
      {presentation && <Banner scope="region" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}
      <Button type="submit" variant="secondary" loading={pending}>
        {label}
      </Button>
    </form>
  );
}

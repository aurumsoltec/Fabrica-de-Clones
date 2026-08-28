'use client';

import { useActionState } from 'react';
import { Button, TextInput, Banner, translate } from '@vyra/ui';
import { revokeUserSessionsAction, type FormActionState } from '../../../actions/control-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

/** EX-P3-01 — administrator revocation; SUPER_ADMIN or ADMIN; the holder is rejected on their next request. */
export function RevokeForm() {
  const [state, formAction, pending] = useActionState(revokeUserSessionsAction, INITIAL_STATE);
  const error = errorPresentation(state.error);

  return (
    <form action={formAction}>
      {error && <Banner scope="page" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <TextInput name="userId" label={translate('controlUsers.userIdLabel')} required />
      <Button type="submit" variant="destructive" loading={pending}>
        {translate('controlUsers.revokeSessions')}
      </Button>
    </form>
  );
}

'use client';

import { useActionState } from 'react';
import { Button, Banner, translate } from '@vyra/ui';
import { revokeOwnSessionAction, type FormActionState, type OwnSession } from '../../../actions/session-actions';
import { errorPresentation } from '../../../../lib/error-presentation';

const INITIAL_STATE: FormActionState = { error: null };

function RevokeButton({ sessionId }: { sessionId: string }) {
  const [state, formAction, pending] = useActionState(revokeOwnSessionAction, INITIAL_STATE);
  const error = errorPresentation(state.error);
  return (
    <form action={formAction}>
      {error && <Banner scope="region" tone="error" message={`${error.message} ${error.nextAction}`} />}
      <input type="hidden" name="sessionId" value={sessionId} />
      <Button type="submit" variant="destructive" loading={pending}>
        {translate('profile.revoke')}
      </Button>
    </form>
  );
}

/** No credential/session token rendered — only the session's own metadata (P15.03 AC-4). */
export function SessionList({ sessions }: { sessions: readonly OwnSession[] }) {
  return (
    <ul className="vyra-session-list">
      {sessions.map((s) => (
        <li key={s.id} className="vyra-session-row">
          <span className="vyra-type-body-sm">
            {translate('profile.lastSeen')}: {new Date(s.lastSeenAt).toLocaleString('pt-BR')}
          </span>
          {s.current ? (
            <span className="vyra-type-label-sm">{translate('profile.currentSession')}</span>
          ) : (
            <RevokeButton sessionId={s.id} />
          )}
        </li>
      ))}
    </ul>
  );
}

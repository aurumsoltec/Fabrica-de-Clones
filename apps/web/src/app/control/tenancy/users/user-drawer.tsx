'use client';

import { useState } from 'react';
import { Banner, Overlay, Select, StatusChip, checkRoleChange, translate } from '@vyra/ui';
import { changeRoleAction, revokeUserSessionsAction } from '../../../actions/control-actions';
import { ControlSensitiveAction } from '../../../../components/control-sensitive-action';
import { errorPresentation } from '../../../../lib/error-presentation';

export interface ControlUserRow {
  id: string;
  email: string;
  internalRole: string;
  status: string;
  mfaEnrolled: boolean;
}

const INTERNAL_ROLE_OPTIONS = [
  'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER',
].map((role) => ({ value: role, label: role }));

/**
 * P23.04 — the user drawer (§33.3): role, MFA state, session revocation.
 * "Sessions" and "audit history" are not independently fetchable here:
 * `POST /control/users/{id}/sessions/revoke` revokes *all* of a user's
 * sessions (no per-session route exists — AC-4 is only partially
 * satisfiable by the current contract, disclosed rather than faked), and
 * this drawer's own audit slice is out of scope for the grid's own fetch;
 * the audit explorer (P23.09) is the full picture.
 */
export function UserDrawer({
  user, roster, actorLabel, actingUserId, onClose,
}: {
  user: ControlUserRow;
  roster: readonly ControlUserRow[];
  actorLabel: string;
  actingUserId: string;
  onClose: () => void;
}) {
  const [newRole, setNewRole] = useState(user.internalRole);
  const [error, setError] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);
  const presentation = errorPresentation(error);

  const check = checkRoleChange(roster, user.id, actingUserId, newRole);

  const submitRoleChange = async () => {
    const formData = new FormData();
    formData.set('userId', user.id);
    formData.set('internalRole', newRole);
    const result = await changeRoleAction({ error: null }, formData);
    if (result.error) setError(result.error);
    else setError(null);
  };

  const submitRevoke = async () => {
    const formData = new FormData();
    formData.set('userId', user.id);
    const result = await revokeUserSessionsAction({ error: null }, formData);
    if (result.error) setError(result.error);
    else {
      setError(null);
      setRevoked(true);
    }
  };

  return (
    <Overlay kind="drawer" open onClose={onClose} title={translate('controlUsers.userDrawerTitle')}>
      <p className="vyra-type-heading-md">{user.email}</p>
      <StatusChip vocabulary="internalUser" state={user.status} />
      <p className="vyra-type-body-sm">{translate('controlUsers.invitationNote')}</p>

      {presentation && <Banner scope="page" tone="error" message={`${presentation.message} ${presentation.nextAction}`} />}

      <section aria-label={translate('controlUsers.changeRole')}>
        <Select
          label={translate('controlUsers.roleLabel')}
          options={INTERNAL_ROLE_OPTIONS}
          value={newRole}
          onChange={(e) => setNewRole(e.target.value)}
        />
        {!check.allowed ? (
          <Banner scope="region" tone="warning" message={check.explanation ?? ''} />
        ) : newRole !== user.internalRole ? (
          <ControlSensitiveAction
            action="role_change"
            actorLabel={actorLabel}
            label={translate('controlUsers.changeRole')}
            onConfirmed={submitRoleChange}
          />
        ) : null}
      </section>

      <section aria-label={translate('controlUsers.revokeSessions')}>
        <p className="vyra-type-body-sm">{translate('controlUsers.revokeAllNote')}</p>
        <p className="vyra-type-body-sm">{translate('controlUsers.revocationTimingNote')}</p>
        {revoked ? (
          <Banner scope="region" tone="success" message={translate('controlUsers.revokeSessions')} />
        ) : (
          <ControlSensitiveAction
            action="session_revoke"
            actorLabel={actorLabel}
            label={translate('controlUsers.revokeSessions')}
            onConfirmed={submitRevoke}
          />
        )}
      </section>
    </Overlay>
  );
}

import { translate } from '../i18n/strings';
import { ROLE_CAPABILITY_MATRIX } from '../shell/sensitive-actions';

/**
 * `control-users` — P23.04 (§33.3, FR-C02).
 *
 * Self-demotion prevention and last-admin protection (AC-3) are pure,
 * independently testable functions — the two protections that keep an
 * administration screen from becoming an access incident, per §33.3's own
 * framing.
 */

export interface RoleRosterEntry {
  readonly id: string;
  readonly internalRole: string;
  readonly status: string;
}

export type RoleChangeRefusalReason = 'self-demotion' | 'last-admin';

export interface RoleChangeCheck {
  readonly allowed: boolean;
  readonly reason?: RoleChangeRefusalReason;
  readonly explanation?: string;
}

const ADMIN_ROLE = 'SUPER_ADMIN';

/**
 * AC-3 — EX-P23-14: the last remaining administrator cannot be demoted, and
 * an operator cannot change their own role (self-demotion prevention),
 * each refused with an explanation rather than silently disabled.
 */
export function checkRoleChange(
  roster: readonly RoleRosterEntry[],
  targetUserId: string,
  actingUserId: string,
  newRole: string,
): RoleChangeCheck {
  if (targetUserId === actingUserId) {
    return { allowed: false, reason: 'self-demotion', explanation: translate('controlUsers.selfDemotionExplanation') };
  }

  const target = roster.find((u) => u.id === targetUserId);
  const wasAdmin = target?.internalRole === ADMIN_ROLE;
  const remainsAdmin = newRole === ADMIN_ROLE;
  if (wasAdmin && !remainsAdmin) {
    const activeAdminCount = roster.filter((u) => u.internalRole === ADMIN_ROLE && u.status === 'active').length;
    if (activeAdminCount <= 1) {
      return { allowed: false, reason: 'last-admin', explanation: translate('controlUsers.lastAdminExplanation') };
    }
  }

  return { allowed: true };
}

/** AC-2 — the role/capability matrix, rendered from `ROLE_CAPABILITY_MATRIX` (sourced from the real `@Guard` role lists, not a duplicated table). */
export function RoleMatrix() {
  const roles = ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CONTENT_STRATEGIST', 'QA_REVIEWER', 'PUBLISHER'] as const;
  return (
    <div className="vyra-table-scroll">
      <table className="vyra-role-matrix" aria-label={translate('controlUsers.roleMatrixTitle')}>
        <caption className="vyra-type-body-sm">{translate('controlUsers.roleMatrixCaption')}</caption>
        <thead>
          <tr>
            <th scope="col">{translate('controlUsers.capabilityColumn')}</th>
            {roles.map((role) => (
              <th key={role} scope="col" data-mono="true">{role}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROLE_CAPABILITY_MATRIX.map((entry) => (
            <tr key={entry.capability}>
              <td>{entry.capability}</td>
              {roles.map((role) => (
                <td key={role} data-granted={entry.roles.includes(role) || undefined}>
                  {entry.roles.includes(role) ? '✓' : ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

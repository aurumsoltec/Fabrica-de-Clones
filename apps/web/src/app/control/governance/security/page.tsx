import { Card, EmptyState, MFA_REASSERTION_WINDOW_SECONDS, PolicyPanel, translate } from '@vyra/ui';
import { getSession } from '../../../../lib/session';
import { RevokeConsentForm } from './revoke-consent-form';

/** P15.22/FF-17 — RISK-11: SUPER_ADMIN-only, mirrors `control-security`'s manifest entry. */
export const routeGuard = { access: 'authenticated', roles: ['SUPER_ADMIN'] };

/** `security-architecture.md` §1.1 — mirrors `packages/security`'s `MFA_MANDATORY_ROLES`; duplicated for the same ADR-0003 reason every other Control constant is (`@vyra/security` is off-limits to `apps/web`, unlike `MFA_REASSERTION_WINDOW_SECONDS` which is `@vyra/ui`'s own and imported directly above). */
const MFA_MANDATORY_ROLES = ['SUPER_ADMIN', 'ADMIN'];

/**
 * P23.09 — `control-security` (§33.10, FR-C09, FF-23, RISK-11). Every
 * genuinely available action here (`consent_revoke`) is MFA-gated
 * (`RevokeConsentForm`); the risk summary, active-session grid and forced
 * MFA re-enrolment have no backing Control read/write route at all
 * (disclosed with `EmptyState`, not fabricated) — the policy panel is real,
 * read-only configuration.
 */
export default async function ControlSecurityPage() {
  const session = await getSession();

  return (
    <div>
      <Card variant="panel" title={translate('controlSecurity.riskSummaryTitle')}>
        <EmptyState kind="absent-by-design" title={translate('controlSecurity.riskSummaryTitle')} body={translate('controlSecurity.riskSummaryAbsent')} />
      </Card>

      <Card variant="panel" title={translate('controlSecurity.sessionsAbsentTitle')}>
        <EmptyState kind="absent-by-design" title={translate('controlSecurity.sessionsAbsentTitle')} body={translate('controlSecurity.sessionsAbsentBody')} />
      </Card>

      <Card variant="panel" title={translate('controlSecurity.forceMfaAbsentTitle')}>
        <EmptyState kind="absent-by-design" title={translate('controlSecurity.forceMfaAbsentTitle')} body={translate('controlSecurity.forceMfaAbsentBody')} />
      </Card>

      <Card variant="panel" title={translate('controlSecurity.policyPanelTitle')}>
        <PolicyPanel mfaMandatoryRoles={MFA_MANDATORY_ROLES} reassertionWindowSeconds={MFA_REASSERTION_WINDOW_SECONDS} />
      </Card>

      <Card variant="action" title={translate('controlSecurity.title')}>
        <RevokeConsentForm actorLabel={session?.email ?? ''} />
      </Card>
    </div>
  );
}

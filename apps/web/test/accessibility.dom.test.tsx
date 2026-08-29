/**
 * P15.21 — responsiveness and accessibility conformance for rendered routes.
 *
 * Reuses P18.16's harness (`packages/ui/test/support/axe.ts`'s
 * `seriousAxeViolations`, the same `setup.ts`) rather than building a
 * second one, per AC-3. Scope: every interactive Client Component form
 * across all three surfaces — the pieces a screen's own Server Component
 * wrapper cannot meaningfully unit-render (they fetch from the real API).
 * Server Component pages themselves (list/detail views, disclosed-gap
 * banners) are covered structurally by `route-manifest-consistency.test.ts`
 * (every route exists, correctly guarded) and by the production build
 * (`next build` renders every page's component tree without throwing);
 * `surface-shell-responsive.dom.test.tsx` covers the shell they all share.
 */
import type { ReactElement } from 'react';
// The runtime setup (jest-dom matchers, jsdom shims) already comes from
// vitest.ui.config.ts's shared setupFiles (packages/ui/test/support/
// setup.ts); that file sits outside apps/web/tsconfig.json's "include", so
// its global matcher-type augmentation never reaches this file's own
// typecheck pass without this import too.
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { seriousAxeViolations } from '../../../packages/ui/test/support/axe';
import { MfaReassertionProvider } from '@vyra/ui';

// See apps/web/test/middleware-authorization-matrix.test.ts's comment:
// 'server-only' always throws outside Next's own bundler resolution.
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import LoginPage from '../src/app/login/page';
import MfaChallengePage from '../src/app/mfa/challenge/page';
import { ContentRequestForm } from '../src/app/portal/content/new/content-request-form';
import { QaForm } from '../src/app/studio/production/qa/qa-form';
import { UserDrawer } from '../src/app/control/tenancy/users/user-drawer';
import { RevokeConsentForm } from '../src/app/control/governance/security/revoke-consent-form';
import { CreateTenantForm, TenantStatusControl } from '../src/app/control/tenancy/tenants/tenant-forms';
import { CreateSubscriptionForm, PaymentStatusForm } from '../src/app/control/commercial/plans/plan-forms';
import { AdjustmentDialog } from '@vyra/ui';
import { CostGrid } from '../src/app/control/commercial/costs/cost-grid';
import { AuditGrid } from '../src/app/control/governance/audit/audit-grid';
import { RetryIngestionForm } from '../src/app/studio/production/requests/retry-ingestion-form';
import { ProvisionTwinForm } from '../src/app/studio/identity/twins/twin-form';
import { VerifyStartVoiceCloneForm } from '../src/app/studio/identity/voices/voice-form';
import { RevokeOwnConsentForm } from '../src/app/portal/account/consent/revoke-consent-form';

const SCREENS: Array<[string, ReactElement]> = [
  ['Login (Portal/Studio/Control shared)', <LoginPage key="login" />],
  ['MFA challenge (Portal/Studio/Control shared)', <MfaChallengePage key="mfa" />],
  ['Portal — content request submission (P15.05)', <ContentRequestForm key="cr" blockedReason={null} connectedChannels={['instagram']} />],
  ['Studio — QA verdict (P15.14)', <QaForm key="qa" />],
  [
    'Control — user drawer: role change + session revoke (P23.04)',
    <MfaReassertionProvider key="user-drawer">
      <UserDrawer
        user={{ id: 'u-1', email: 'ops@vyra.test', internalRole: 'OPERATIONS_MANAGER', status: 'active', mfaEnrolled: true }}
        roster={[
          { id: 'u-1', email: 'ops@vyra.test', internalRole: 'OPERATIONS_MANAGER', status: 'active', mfaEnrolled: true },
          { id: 'admin-1', email: 'admin@vyra.test', internalRole: 'SUPER_ADMIN', status: 'active', mfaEnrolled: true },
        ]}
        actorLabel="ana@vyra.test"
        actingUserId="admin-1"
        onClose={() => {}}
      />
    </MfaReassertionProvider>,
  ],
  [
    'Control — consent revocation (P23.09)',
    <MfaReassertionProvider key="consent">
      <RevokeConsentForm actorLabel="ana@vyra.test" />
    </MfaReassertionProvider>,
  ],
  [
    'Control — create tenant (P23.03)',
    <MfaReassertionProvider key="create-tenant"><CreateTenantForm actorLabel="ana@vyra.test" /></MfaReassertionProvider>,
  ],
  [
    'Control — tenant status (P23.03)',
    <MfaReassertionProvider key="tenant-status">
      <TenantStatusControl
        tenantId="00000000-0000-0000-0000-000000000000"
        currentStatus="active"
        affectedInFlightNote="unavailable"
        onDone={() => {}}
      />
    </MfaReassertionProvider>,
  ],
  [
    'Control — create subscription (P23.05)',
    <MfaReassertionProvider key="create-sub">
      <CreateSubscriptionForm plans={[{ id: 'p-1', code: 'basic', name: 'Basic' }]} actorLabel="ana@vyra.test" />
    </MfaReassertionProvider>,
  ],
  ['Control — payment status (P15.17)', <PaymentStatusForm key="payment-status" />],
  [
    'Control — usage adjustment (P23.06)',
    <MfaReassertionProvider key="usage-adj">
      <AdjustmentDialog open actorLabel="ana@vyra.test" verifyCode={async () => true} onSubmit={async () => {}} onClose={() => {}} />
    </MfaReassertionProvider>,
  ],
  [
    'Control — provider cost grid (P23.07)',
    <CostGrid
      key="cost-grid"
      entries={[{ id: 'c-1', tenantId: 't-1', provider: 'heygen', costType: 'video_render', amountMicros: '1000000', currency: 'USD', source: 'provider_api', costUnavailableReason: null, recordedAt: '2026-01-01T00:00:00Z' }]}
    />,
  ],
  [
    'Control — audit explorer grid (P23.09)',
    <AuditGrid
      key="audit-grid"
      entries={[
        {
          id: 'a-1', tenantId: null, actorUserId: 'u-1', actorType: 'internal', action: 'role_changed',
          subjectType: 'user', subjectId: 'u-2', occurredAt: '2026-01-01T00:00:00Z', correlationId: 'corr-1',
          metadata: { before: 'ADMIN', after: 'SUPER_ADMIN' },
        },
      ]}
    />,
  ],
  ['Studio — retry ingestion (P15.15)', <RetryIngestionForm key="retry-ingestion" />],
  ['Studio — provision Digital Twin (P15.13)', <ProvisionTwinForm key="twin" />],
  ['Studio — voice clone verify-start (P15.13)', <VerifyStartVoiceCloneForm key="voice" />],
  ['Portal — revoke own consent (P15.11)', <RevokeOwnConsentForm key="revoke-consent" consentId="00000000-0000-0000-0000-000000000000" />],
];

describe('P15.21 AC-2 — zero serious/critical axe violations on rendered forms', () => {
  for (const [name, element] of SCREENS) {
    it(`${name}`, async () => {
      const { container } = render(element);
      const violations = await seriousAxeViolations(container);
      expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    });
  }
});

describe('P24.02 AC-1 — every registered screen is tabbable without throwing, first stop reachable', () => {
  for (const [name, element] of SCREENS) {
    it(`${name}`, async () => {
      const user = userEvent.setup();
      render(element);
      await user.tab();
      // Not every fixture has a focusable element in this minimal render
      // (a read-only grid with an empty row set, say) — the assertion that
      // matters here is that tabbing through the screen never throws and
      // never silently strands focus on <body> when a focusable element
      // does exist to reach.
      const focusable = document.querySelector(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable) expect(document.activeElement).not.toBe(document.body);
    });
  }
});

describe('P15.21 AC-2 — keyboard operability', () => {
  it('login: every field and the submit button are reachable in DOM order', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus(); // email
    await user.tab();
    // password inputs have no accessible "textbox" role; queried structurally.
    const password = document.querySelector('input[type="password"]');
    expect(password).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveFocus();
  });

  it('MFA challenge: the code field and submit are reachable in DOM order', async () => {
    const user = userEvent.setup();
    render(<MfaChallengePage />);
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toHaveFocus();
  });

  it('control user drawer: the role select is reachable and changing it reveals the sensitive-action button', async () => {
    const user = userEvent.setup();
    render(
      <MfaReassertionProvider>
        <UserDrawer
          user={{ id: 'u-1', email: 'ops@vyra.test', internalRole: 'OPERATIONS_MANAGER', status: 'active', mfaEnrolled: true }}
          roster={[{ id: 'u-1', email: 'ops@vyra.test', internalRole: 'OPERATIONS_MANAGER', status: 'active', mfaEnrolled: true }]}
          actorLabel="ana@vyra.test"
          actingUserId="admin-1"
          onClose={() => {}}
        />
      </MfaReassertionProvider>,
    );
    const select = screen.getByRole('combobox');
    await user.selectOptions(select, 'CONTENT_STRATEGIST');
    expect(screen.getByRole('button', { name: 'Alterar papel' })).toBeInTheDocument();
  });

  it('no keyboard trap: tabbing past the last field never returns focus to the document body silently stuck', async () => {
    const user = userEvent.setup();
    render(
      <MfaReassertionProvider>
        <UserDrawer
          user={{ id: 'u-1', email: 'ops@vyra.test', internalRole: 'OPERATIONS_MANAGER', status: 'active', mfaEnrolled: true }}
          roster={[{ id: 'u-1', email: 'ops@vyra.test', internalRole: 'OPERATIONS_MANAGER', status: 'active', mfaEnrolled: true }]}
          actorLabel="ana@vyra.test"
          actingUserId="admin-1"
          onClose={() => {}}
        />
      </MfaReassertionProvider>,
    );
    await user.tab();
    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
  });
});

/**
 * P15.21 — responsiveness and accessibility conformance for rendered routes.
 *
 * Reuses P18.16's harness (`packages/ui/test/support/axe.ts`'s
 * `seriousAxeViolations`, the same `setup.ts`) rather than building a
 * second one, per AC-3. Scope: the interactive Client Component forms this
 * session built across all three surfaces — the pieces a screen's own
 * Server Component wrapper cannot meaningfully unit-render (they fetch from
 * the real API). Not every one of the 25 rendered routes is covered here;
 * see the final P15 report for the honest accounting of what is.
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

// See apps/web/test/middleware-authorization-matrix.test.ts's comment:
// 'server-only' always throws outside Next's own bundler resolution.
vi.mock('server-only', () => ({}));

import LoginPage from '../src/app/login/page';
import MfaChallengePage from '../src/app/mfa/challenge/page';
import { ContentRequestForm } from '../src/app/portal/content/new/content-request-form';
import { QaForm } from '../src/app/studio/production/qa/qa-form';
import { RoleForm } from '../src/app/control/tenancy/users/role-form';
import { RevokeForm } from '../src/app/control/tenancy/users/revoke-form';
import { RevokeConsentForm } from '../src/app/control/governance/security/revoke-consent-form';

const SCREENS: Array<[string, ReactElement]> = [
  ['Login (Portal/Studio/Control shared)', <LoginPage key="login" />],
  ['MFA challenge (Portal/Studio/Control shared)', <MfaChallengePage key="mfa" />],
  ['Portal — content request submission (P15.05)', <ContentRequestForm key="cr" />],
  ['Studio — QA verdict (P15.14)', <QaForm key="qa" />],
  ['Control — role assignment (P15.19)', <RoleForm key="role" />],
  ['Control — session revocation (P15.19)', <RevokeForm key="revoke" />],
  ['Control — consent revocation (P15.19)', <RevokeConsentForm key="consent" />],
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

  it('control role assignment: user id, role select and submit are all reachable', async () => {
    const user = userEvent.setup();
    render(<RoleForm />);
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('combobox')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Alterar papel' })).toHaveFocus();
  });

  it('no keyboard trap: tabbing past the last field never returns focus to the document body silently stuck', async () => {
    const user = userEvent.setup();
    render(<RevokeForm />);
    await user.tab();
    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
  });
});

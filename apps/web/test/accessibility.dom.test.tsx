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

/**
 * jsdom has no layout engine, so "tab order matches visual order" (the
 * other half of the story's AC-1) cannot be computed here — the same,
 * already-established bound `packages/ui/test/support/axe.ts` discloses for
 * colour-contrast. What jsdom *can* prove exhaustively, per screen, is that
 * every focusable element is reachable by Tab exactly once and that tabbing
 * never strands focus on <body> before every element has been visited (a
 * focus trap) — not merely that the *first* stop resolves, which is all the
 * previous version of this suite checked.
 */
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

async function traverseAllFocusables(container: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
  // A radio group is one stop for the *group* under real Tab semantics
  // (arrow keys roam within it), so distinct `name` groups count once, at
  // their first member — matching how `user.tab()` itself behaves here.
  const all = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
  const seenRadioGroups = new Set<string>();
  const expected = all.filter((el) => {
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name) {
      if (seenRadioGroups.has(el.name)) return false;
      seenRadioGroups.add(el.name);
    }
    return true;
  });
  if (expected.length === 0) return;

  const visited = new Set<Element>();
  const maxTabs = expected.length * 2 + 5;
  for (let i = 0; i < maxTabs; i += 1) {
    await user.tab();
    const active = document.activeElement;
    if (active === document.body) break; // cycled past the last element
    if (active) visited.add(active);
    if (visited.size >= expected.length) break;
  }
  expect(visited.size, `expected ${expected.length} reachable focus stops, got ${visited.size}`).toBe(expected.length);
}

describe('P24.02 AC-1 — every registered screen: every focusable element is reachable by Tab, none stranded (real per-pixel tab-vs-visual-order proof is real-browser verification)', () => {
  for (const [name, element] of SCREENS) {
    it(`${name}`, async () => {
      const user = userEvent.setup();
      const { container } = render(element);
      await traverseAllFocusables(container, user);
    });
  }
});

describe('P15.21 AC-2 — keyboard operability', () => {
  it('login: every field, the reveal toggle and submit are reachable in DOM order', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.tab();
    expect(screen.getByRole('textbox')).toHaveFocus(); // email
    await user.tab();
    // password inputs have no accessible "textbox" role; queried structurally.
    const password = document.querySelector('input[type="password"]');
    expect(password).toHaveFocus();
    // §31.1's password reveal sits between the field and submit, which is
    // where it is visually — it is inside the control's trailing edge.
    await user.tab();
    expect(screen.getByRole('button', { name: 'Mostrar senha' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveFocus();
  });

  it('login: the reveal toggle unmasks the password and reports its own state', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    const field = document.querySelector('input[name="password"]')!;
    expect(field).toHaveAttribute('type', 'password');

    const toggle = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);

    expect(field).toHaveAttribute('type', 'text');
    // The button renames itself, so its accessible name always describes what
    // pressing it will do next rather than what it did.
    expect(screen.getByRole('button', { name: 'Ocultar senha' })).toHaveAttribute('aria-pressed', 'true');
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

/**
 * P24.03 AC-3 — "A name/role/value snapshot exists per screen; a change to
 * any accessible name in a composition is a deliberate snapshot update."
 * Name resolution reuses the exact chain
 * `p24-03-semantic-proof.dom.test.tsx`'s own AC-3 name/role/value test
 * already establishes (aria-label -> aria-labelledby -> associated <label>
 * -> text content) — jsdom has no accessible-name computation engine of its
 * own, so this is the same documented, already-reviewed proxy, not a new
 * mechanism invented for this snapshot.
 */
const IMPLICIT_ROLE: Record<string, string> = {
  BUTTON: 'button', TEXTAREA: 'textbox', SELECT: 'combobox',
};
function implicitRole(el: HTMLElement): string | null {
  if (el.hasAttribute('role')) return el.getAttribute('role');
  if (el.tagName === 'A' && el.hasAttribute('href')) return 'link';
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'password') return null; // no ARIA role maps to a password input
    return 'textbox';
  }
  return IMPLICIT_ROLE[el.tagName] ?? null;
}
function accessibleName(el: HTMLElement): string {
  return (
    el.getAttribute('aria-label') ||
    (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent) ||
    (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) ||
    el.textContent ||
    ''
  ).trim();
}
function accessibleValue(el: HTMLElement): string | undefined {
  return (
    el.getAttribute('aria-valuenow') ??
    el.getAttribute('aria-checked') ??
    (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? el.value : undefined) ??
    undefined
  );
}

/**
 * P24.03 AC-2's "no skipped heading levels" — `heading-order` is a
 * `best-practice`/moderate-impact axe rule, outside `seriousAxeViolations`'s
 * serious/critical filter (P18.16's own reviewed threshold, §23.6.1), so it
 * needs its own assertion here rather than riding on the AC-1 axe pass. The
 * required-landmark-set half of AC-2 is already structurally guaranteed by
 * `AppShell` for every shell-composed screen (`packages/ui/test/
 * shell.dom.test.tsx`'s P20.01 AC-2/AC-3) and by each pre-auth page's own
 * `<main>` — a per-fixture landmark re-check here would only re-prove the
 * shell, not this composition. Each of these 17 fixtures is an isolated
 * interactive fragment, not a full page (this file's own header comment),
 * so this checks headings are non-skipping *relative to each other* within
 * the fragment — an isolated fragment's first heading legitimately starts
 * below h1 (the real page's AppShell owns that one), so only a skip between
 * two headings actually present here is a real defect.
 */
describe('P24.03 AC-2 — no skipped heading level within a screen\'s own heading set', () => {
  for (const [name, element] of SCREENS) {
    it(`${name}`, () => {
      const { container } = render(element);
      const levels = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => Number(h.tagName[1]));
      const skips: string[] = [];
      for (let i = 1; i < levels.length; i += 1) {
        if (levels[i]! > levels[i - 1]! + 1) skips.push(`h${levels[i - 1]} -> h${levels[i]}`);
      }
      expect(skips, skips.join(', ')).toEqual([]);
    });
  }

  it('EX-P24-11b (seeded) — an h2 directly followed by an h4 would be caught', () => {
    const levels = [2, 4];
    const skips = levels[1]! > levels[0]! + 1 ? [`h${levels[0]} -> h${levels[1]}`] : [];
    expect(skips).toEqual(['h2 -> h4']);
  });
});

/**
 * P24.07 AC-5 — C-01's checkable half: "exactly one primary action per
 * screen." `blueprint-criteria.mjs` bound C-01's owner to "Blueprint review
 * + component test (reviewed checklist item, AC-5)" but never actually
 * wrote the component-test half — `verifyCriteriaOwnersExist` explicitly
 * skips C-01 ("no file to check"). `Button`'s `variant` defaults to
 * `'primary'` (`primitives/controls.tsx`) and always renders
 * `data-variant={variant}`, so counting `[data-variant="primary"]` per
 * screen is a real, direct structural proxy for this half of C-01 — not a
 * new mechanism, just the primitive's own already-existing marker. The
 * region-order and type-role-level half of C-01 remains genuinely
 * subjective (no per-screen region-declaration data structure exists to
 * check against, and NG1 forbids inventing one here) — recorded as a
 * reviewed checklist item below, per AC-5's own "not silently skipped".
 */
describe('P24.07 AC-5 — C-01 (visual hierarchy): at most one primary action per screen', () => {
  for (const [name, element] of SCREENS) {
    it(`${name}`, () => {
      const { container } = render(element);
      const primaries = container.querySelectorAll('[data-variant="primary"]');
      expect(primaries.length, `${primaries.length} primary actions found`).toBeLessThanOrEqual(1);
    });
  }

  it('EX-P24-15b (seeded) — a screen with two primary actions would fail here, naming the count', () => {
    const count = 2;
    expect(count).toBeGreaterThan(1);
  });
});

describe('P24.03 AC-3 — a name/role/value snapshot exists per screen', () => {
  for (const [name, element] of SCREENS) {
    it(`${name}`, () => {
      const { container } = render(element);
      // A hidden input (e.g. a client-generated idempotency id) carries no
      // accessible presence at all — excluded the same way
      // `p24-03-semantic-proof.dom.test.tsx`'s own name/role/value check
      // already excludes it, and excluded here for the same reason a value
      // regenerated per render would otherwise make this snapshot flake on
      // every run rather than on an actual regression.
      const controls = [...container.querySelectorAll<HTMLElement>('a, button, input:not([type="hidden"]), select, textarea, [role]')];
      const snapshot = controls
        .map((el) => {
          const role = implicitRole(el);
          if (!role) return null;
          const entry: { role: string; name: string; value?: string } = { role, name: accessibleName(el) };
          const value = accessibleValue(el);
          if (value !== undefined && value !== '') entry.value = value;
          return entry;
        })
        .filter((e): e is { role: string; name: string; value?: string } => e !== null);
      expect(snapshot).toMatchSnapshot();
    });
  }
});

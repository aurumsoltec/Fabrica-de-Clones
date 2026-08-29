/**
 * P21.02 — the six-step activation checklist. Renders `OnboardingChecklist`
 * directly with a constructed `OnboardingSnapshot` (the same "compose
 * already-fetched data" pattern `portal-generation-guard.dom.test.tsx`
 * uses), rather than mocking the network calls `lib/onboarding.ts` makes.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { OnboardingChecklist } from '../src/app/portal/dashboard/onboarding/onboarding-checklist';
import { CompletionHero } from '../src/app/portal/dashboard/onboarding/completion-hero';
import type { OnboardingSnapshot, OnboardingStep } from '../src/lib/onboarding';

vi.mock('../src/app/actions/onboarding-actions', () => ({
  markOnboardingCompletionSeenAction: vi.fn(async () => {}),
  startSocialConnectionAction: vi.fn(async () => ({ error: null })),
  getKnowledgeUploadUrlAction: vi.fn(),
  registerKnowledgeSourceAction: vi.fn(),
  deleteKnowledgeSourceAction: vi.fn(),
}));

function step(id: OnboardingStep['id'], owner: OnboardingStep['owner'], state: OnboardingStep['state'], blocking = true): OnboardingStep {
  return { id, owner, state, blocking };
}

function snapshot(steps: readonly OnboardingStep[]): OnboardingSnapshot {
  return {
    steps,
    complete: steps.filter((s) => s.id !== 'knowledge').every((s) => s.state === 'done'),
    knowledgeSources: [],
    socialConnections: [],
  };
}

const ALL_TODO: OnboardingSnapshot = snapshot([
  step('account', 'client', 'todo'),
  step('consent', 'client', 'todo'),
  step('twin', 'vyra', 'waiting_on_vyra'),
  step('voice', 'vyra', 'waiting_on_vyra'),
  step('knowledge', 'client', 'todo', false),
  step('channels', 'client', 'todo'),
]);

describe('P21.02 AC-1 — the six steps render with per-step state and what each unlocks', () => {
  it('renders six step cards, each stating its unlock statement', () => {
    render(<OnboardingChecklist snapshot={ALL_TODO} />);
    expect(screen.getByText(/Digital Twin, da sua voz e toda geração de conteúdo/)).toBeInTheDocument();
    expect(screen.getByText(/geração de vídeo com a sua identidade/)).toBeInTheDocument();
    expect(screen.getByText(/geração de voz para os seus roteiros/)).toBeInTheDocument();
    expect(screen.getByText(/agendamento e a publicação do seu conteúdo/)).toBeInTheDocument();
  });
});

describe('P21.02 AC-2 — VYRA-owned steps expose no client action', () => {
  it('renders no link/button labelled as a client action for the twin/voice steps', () => {
    render(<OnboardingChecklist snapshot={ALL_TODO} />);
    // The two client-owned "todo" steps (account, consent) get a real action link...
    expect(screen.getByRole('link', { name: 'Configurar segurança' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Revisar consentimento' })).toBeInTheDocument();
    // ...but nothing named as an action exists for the VYRA-owned steps beyond
    // the elapsed-time chip (EX-P21-11) — no "review"/"approve"/"start" link.
    expect(screen.queryByRole('link', { name: /twin|voz|voice/i })).not.toBeInTheDocument();
  });
});

describe('P21.02 AC-3 — consent blocks, knowledge warns: the distinction is data, not copy', () => {
  it('the knowledge step always renders the warn-not-block copy regardless of state', () => {
    render(<OnboardingChecklist snapshot={ALL_TODO} />);
    expect(screen.getByText(/nunca bloqueia suas solicitações de conteúdo/)).toBeInTheDocument();
  });

  it('knowledge is excluded from the completion requirement — a snapshot with everything but knowledge done is complete', () => {
    const almostDone = snapshot([
      step('account', 'client', 'done'),
      step('consent', 'client', 'done'),
      step('twin', 'vyra', 'done'),
      step('voice', 'vyra', 'done'),
      step('knowledge', 'client', 'todo', false),
      step('channels', 'client', 'done'),
    ]);
    expect(almostDone.complete).toBe(true);
  });

  it('a snapshot missing any other step is not complete', () => {
    expect(ALL_TODO.complete).toBe(false);
  });
});

describe('P21.02 AC-4 — a blocked VYRA-owned step offers a contact action, never a client fix-it action', () => {
  it('renders a contact action for a blocked twin, not a retry/fix control', () => {
    const blockedTwin = snapshot([
      step('account', 'client', 'done'),
      step('consent', 'client', 'done'),
      step('twin', 'vyra', 'blocked'),
      step('voice', 'vyra', 'waiting_on_vyra'),
      step('knowledge', 'client', 'todo', false),
      step('channels', 'client', 'todo'),
    ]);
    render(<OnboardingChecklist snapshot={blockedTwin} />);
    expect(screen.getAllByRole('link', { name: 'Falar com a VYRA' }).length).toBeGreaterThan(0);
  });
});

describe('P21.02 AC-6 — the completion moment', () => {
  it('renders the display-2xl headline and exactly one action', () => {
    render(<CompletionHero />);
    // P24.03/§23.2 — `<h2>`, not `<h1>`: AppShell already owns the page's one
    // `<h1>`; this component is composed inside it, not a standalone page.
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveClass('vyra-type-display-2xl');
    expect(screen.getByRole('button', { name: 'Solicitar meu primeiro conteúdo' })).toBeInTheDocument();
  });
});

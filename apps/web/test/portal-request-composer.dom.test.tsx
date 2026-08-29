/**
 * P21.04 — the content request composer's marking polarity (AC-2) and
 * channel selector (AC-3).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ContentRequestForm } from '../src/app/portal/content/new/content-request-form';

describe('P21.04 AC-2 — marking polarity inverts: required fields carry a visible Required tag', () => {
  it('renders a "Required" tag for objective and channel, and none for optional fields', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);
    const requiredTags = screen.getAllByText('Obrigatório');
    // Exactly the two required fields (objective, channel) — not one per field.
    expect(requiredTags).toHaveLength(2);
  });
});

describe('P21.04 AC-3 — the channel selector lists connected channels only', () => {
  it('offers only the connected platform as a selectable option', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);
    // `exact: false`/regex — the required-mark's `*` sits inside the label's
    // own text content (visually hidden via `aria-hidden`, but still part of
    // `textContent`, which is what the default exact-match label query reads).
    const select = screen.getByLabelText(/^Canal/);
    const options = Array.from((select as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toEqual(['instagram']);
  });

  it('a disconnected platform is never a selectable option, and instead offers a connect action', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);
    // `exact: false`/regex — the required-mark's `*` sits inside the label's
    // own text content (visually hidden via `aria-hidden`, but still part of
    // `textContent`, which is what the default exact-match label query reads).
    const select = screen.getByLabelText(/^Canal/);
    const options = Array.from((select as HTMLSelectElement).options).map((o) => o.value);
    expect(options).not.toContain('facebook');
    expect(options).not.toContain('tiktok');
    expect(screen.getByRole('button', { name: 'Conectar Facebook' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conectar TikTok' })).toBeInTheDocument();
  });

  it('renders a first-run message inside the channel field, not an unusable empty select, when nothing is connected', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={[]} />);
    expect(screen.queryByLabelText('Canal')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Nenhum canal conectado ainda/).length).toBeGreaterThan(0);
  });
});

describe('P21.04 AC-1 — required block first, everything else progressively disclosed', () => {
  it('optional fields sit behind an "Add details" disclosure', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);
    const details = screen.getByText('Adicionar detalhes').closest('details');
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByLabelText('Assunto')).toBeInTheDocument();
  });
});

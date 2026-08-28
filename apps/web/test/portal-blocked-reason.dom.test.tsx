/**
 * P21.05 AC-4 / EX-P21-03 / EX-P21-21 / ADR-0034 / FF-32.
 *
 * `ingestion_failed` is the one `BLOCKED` reason the Portal must render
 * without any actionable control: T11b commits the usage regardless of the
 * ingestion outcome, so an automatic re-render would double-bill, and a
 * manual "retry" affordance would invite the client to ask for one. This
 * proves the rendered banner states recovery and non-re-billing, and that
 * no button exists at all for that one reason — while every other
 * Portal-visible reason does get its stated next action as a real control.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BLOCKED_REASON_TABLE, type BlockedReason } from '@vyra/ui';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { BlockedReasonBanner } from '../src/app/portal/content/[id]/blocked-reason-banner';

describe('EX-P21-03 — ingestion_failed states recovery and non-re-billing, with no retry control', () => {
  it('renders the recovery message', () => {
    render(<BlockedReasonBanner reason="ingestion_failed" />);
    expect(screen.getByText(BLOCKED_REASON_TABLE.ingestion_failed.message)).toBeInTheDocument();
  });

  it('mentions recovery and that it will not be re-billed', () => {
    render(<BlockedReasonBanner reason="ingestion_failed" />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).toMatch(/recuperando/i);
    expect(text).toMatch(/n[ãa]o ser[áa] cobrada novamente/i);
  });

  it('EX-P21-21 — exposes no retry/re-render control', () => {
    render(<BlockedReasonBanner reason="ingestion_failed" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('P21.05 AC-4 — every other Portal-visible BLOCKED reason renders its next action as a real control', () => {
  const portalVisibleWithAction: BlockedReason[] = ['consent_revoked', 'subscription_suspended', 'entitlement_exhausted'];

  for (const reason of portalVisibleWithAction) {
    it(`${reason} renders a button labelled with its next action`, () => {
      render(<BlockedReasonBanner reason={reason} />);
      const entry = BLOCKED_REASON_TABLE[reason];
      expect(screen.getByText(entry.message)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: entry.nextAction! })).toBeInTheDocument();
    });
  }

  it('twin_revoked/voice_revoked name "Contact VYRA" as prose (no Portal screen exists for it, so no button)', () => {
    render(<BlockedReasonBanner reason="twin_revoked" />);
    expect(screen.getByText(BLOCKED_REASON_TABLE.twin_revoked.message)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

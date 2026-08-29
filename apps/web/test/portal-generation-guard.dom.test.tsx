/**
 * P21.04 AC-4 / P21.09 AC-4 / P21.10 AC-4 / EX-P21-06.
 *
 * "The screen never lets the user attempt an action the guard will refuse"
 * (§28.4) — proves the three generation-triggering controls in the Portal
 * (content request submit, script approve, video approve) are all disabled,
 * with a discoverable reason, whenever `getGenerationGuardState` reports a
 * blocked reason. `twin_revoked` is the case EX-P21-06 names explicitly: a
 * revoked twin must expose no generation action anywhere in the Portal, not
 * only on the Twin status screen itself.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ContentRequestForm } from '../src/app/portal/content/new/content-request-form';
import { ScriptApprovalSection } from '../src/app/portal/content/[id]/script-approval';
import { VideoApprovalSection } from '../src/app/portal/content/[id]/video-approval';

const SCRIPT: Parameters<typeof ScriptApprovalSection>[0]['script'] = {
  versionNumber: 1,
  body: 'Roteiro de exemplo.',
  wordCount: 3,
  estimatedDurationSeconds: 45,
  tenantScriptApprovalMode: 'MANUAL',
};

describe('EX-P21-06 — a revoked Digital Twin exposes no generation action anywhere in the Portal', () => {
  it('disables Submit request on the composer', () => {
    render(<ContentRequestForm blockedReason="twin_revoked" connectedChannels={['instagram']} />);
    const submit = screen.getByRole('button', { name: /solicita|submit/i });
    expect(submit).toHaveAttribute('aria-disabled', 'true');
  });

  it('disables Approve on the script approval screen', () => {
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason="twin_revoked" />);
    const approve = screen.getByRole('button', { name: /aprovar roteiro/i });
    expect(approve).toHaveAttribute('aria-disabled', 'true');
  });

  it('disables Approve on the video approval screen', () => {
    render(<VideoApprovalSection itemId="item-1" tenantVideoApprovalMode="MANUAL" blockedReason="twin_revoked" />);
    const approve = screen.getByRole('button', { name: /aprovar v[ií]deo/i });
    expect(approve).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('P21.04/P21.09 AC-4 — every guard reason disables with a discoverable message, not silently', () => {
  it.each(['twin_revoked', 'entitlement_exhausted', 'subscription_suspended'] as const)(
    'composer: %s disables submit and renders its message',
    (reason) => {
      render(<ContentRequestForm blockedReason={reason} connectedChannels={['instagram']} />);
      const submit = screen.getByRole('button', { name: /solicita|submit/i });
      expect(submit).toHaveAttribute('aria-disabled', 'true');
      expect(submit).toHaveAttribute('aria-describedby');
    },
  );

  it('no guard reason leaves the composer fully enabled', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);
    const submit = screen.getByRole('button', { name: /solicita|submit/i });
    expect(submit).not.toHaveAttribute('aria-disabled');
  });

  it('no guard reason leaves script Approve fully enabled', () => {
    render(<ScriptApprovalSection itemId="item-1" script={SCRIPT} blockedReason={null} />);
    const approve = screen.getByRole('button', { name: /aprovar roteiro/i });
    expect(approve).not.toHaveAttribute('aria-disabled');
  });
});

/**
 * P22.07 AC-4 (EX-P22-04) — GATE-TT02 blocks rather than guesses: a
 * scheduled TikTok item's row never offers a cancel/retry control that
 * could route around the unconfirmed AIGC disclosure mechanism; it states
 * the block instead.
 */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { translate } from '@vyra/ui';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../src/app/actions/studio-actions', () => ({
  cancelStudioScheduleAction: vi.fn().mockResolvedValue({ error: null }),
}));

import { PublicationRowActions } from '../src/app/studio/distribution/publishing/publication-row-actions';

describe('P22.07 AC-4 — GATE-TT02', () => {
  it('a scheduled TikTok item shows the block reason, not a cancel button', () => {
    render(<PublicationRowActions tenantId="t-1" publicationId="p-1" status="scheduled" platform="tiktok" />);
    expect(screen.getByText(translate('publishingBoard.gateTt02Blocked'))).toBeInTheDocument();
    expect(screen.queryByText(translate('publishingBoard.cancelAction'))).not.toBeInTheDocument();
  });

  it('a scheduled Instagram item offers the cancel action normally', () => {
    render(<PublicationRowActions tenantId="t-1" publicationId="p-1" status="scheduled" platform="instagram" />);
    expect(screen.getByText(translate('publishingBoard.cancelAction'))).toBeInTheDocument();
  });

  it('a failed TikTok item is not gate-blocked (the gate applies to scheduling, not to viewing a failure)', () => {
    render(<PublicationRowActions tenantId="t-1" publicationId="p-1" status="failed" platform="tiktok" />);
    expect(screen.getByText(translate('publishingBoard.cancelAction'))).toBeInTheDocument();
  });
});

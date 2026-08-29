/** P21.06 — the library media tile: AI disclosure (AC-4), poster fallback (AC-5), archived treatment (AC-7). */
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../src/app/actions/content-actions', () => ({
  requestSignedMediaUrl: vi.fn(async () => ({ url: 'https://cdn.example/signed', expiresAt: new Date(Date.now() + 60_000).toISOString() })),
}));

import { MediaTile } from '../src/app/portal/library/media-tile';
import { AiDisclosureBadge } from '../src/components/ai-disclosure-badge';
import type { LibraryTileData } from '../src/lib/library-items';

const BASE_TILE: LibraryTileData = {
  id: 'item-1',
  state: 'PUBLISHED',
  mediaAssetId: 'media-1',
  updatedAt: new Date().toISOString(),
  channel: 'instagram',
  durationSeconds: 65,
};

describe('P21.06 AC-4 — AI disclosure is present on every tile and takes no suppressing prop', () => {
  it('AiDisclosureBadge accepts zero props — there is no capability to hide it', () => {
    expect(AiDisclosureBadge.length).toBe(0);
    render(<AiDisclosureBadge />);
    expect(screen.getByRole('status')).toHaveAttribute('data-disclosure', 'ai');
  });

  it('every rendered tile carries the disclosure', () => {
    render(<MediaTile tile={BASE_TILE} />);
    expect(screen.getByText('Conteúdo gerado por IA')).toBeInTheDocument();
  });
});

describe('P21.06 AC-5 — a missing poster renders a titled sunken frame, never a spinner', () => {
  it('renders the poster fallback text, not a loading indicator', () => {
    render(<MediaTile tile={BASE_TILE} />);
    expect(screen.getByText('Sem imagem de capa')).toBeInTheDocument();
    expect(document.querySelector('[data-treatment="skeleton"]')).toBeNull();
  });
});

describe('P21.06 AC-7 — archived assets render dimmed with an Archived chip and remain playable', () => {
  it('an archived tile carries the archived data attribute and chip, and its trigger is still a real button', () => {
    render(<MediaTile tile={{ ...BASE_TILE, state: 'ARCHIVED' }} />);
    expect(document.querySelector('.vyra-archived-chip')).toHaveTextContent('Arquivado');
    expect(document.querySelector('[data-archived="true"]')).not.toBeNull();
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('a non-archived tile carries no archived chip', () => {
    render(<MediaTile tile={BASE_TILE} />);
    expect(document.querySelector('.vyra-archived-chip')).toBeNull();
  });
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  Button, Card, DeterminateProgress, EMPTY_KINDS, ERROR_SCOPES, EmptyState,
  ErrorState, INLINE_SPINNER_MAX_PX, InlineSpinner, LOADING_TREATMENTS,
  LiveStateChip, SKELETON_MAX_MS, SKELETON_MIN_MS, Skeleton, retryIsSafe,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';
import { setReducedMotion } from './support/setup';

/** P18.14 — loading, empty and error states (§18, §19, §20). */

describe('AC-1 — the skeleton is composed from the same primitives', () => {
  const Content = () => <Card title="Usage" eyebrow="Cycle">body</Card>;

  it('geometry cannot drift: the skeleton wraps the real subtree', () => {
    const { container: loading } = render(<Skeleton loading><Content /></Skeleton>);
    const { container: loaded } = render(<Skeleton loading={false}><Content /></Skeleton>);

    const skeletonGeometry = loading.querySelector('[data-skeleton-geometry]')!;
    // Same markup, so the same height — a hand-drawn skeleton is what makes
    // content jump when it resolves.
    expect(skeletonGeometry.innerHTML).toBe(loaded.innerHTML);
  });

  it('is announced as busy', () => {
    const { container } = render(<Skeleton loading><Content /></Skeleton>);
    expect(container.querySelector('.vyra-skeleton')).toHaveAttribute('aria-busy', 'true');
  });
});

describe('AC-2 — loading selection (§18.1)', () => {
  it('declares the four sanctioned treatments', () => {
    expect([...LOADING_TREATMENTS]).toEqual(['skeleton', 'inline-spinner', 'determinate', 'live-chip']);
  });

  it('no full-page spinner is expressible — the inline spinner is capped', () => {
    expect(INLINE_SPINNER_MAX_PX).toBe(24);
    expect(() => render(<InlineSpinner label="Saving" sizePx={64} />)).toThrow(/capped at 24px/);
  });

  it('an inline spinner within the cap renders', () => {
    render(<InlineSpinner label="Saving" sizePx={16} />);
    expect(screen.getByRole('status', { name: 'Saving' })).toBeInTheDocument();
  });

  it('determinate progress is used for measurable jobs', () => {
    render(<DeterminateProgress label="Upload" value={40} />);
    expect(screen.getByLabelText('Upload')).toHaveAttribute('value', '40');
  });

  it('indeterminate jobs get a live chip with elapsed time, not a fake bar', () => {
    render(<LiveStateChip label="Renderizando" elapsedSeconds={42} />);
    const chip = screen.getByRole('status');
    expect(chip).toHaveAttribute('data-elapsed', '42');
    expect(chip).toHaveTextContent('42s');
  });
});

describe('AC-3 — skeleton timing and reduced motion', () => {
  it('declares the 200ms floor and 8s ceiling', () => {
    expect(SKELETON_MIN_MS).toBe(200);
    expect(SKELETON_MAX_MS).toBe(8_000);
  });

  it('switches to an error state after the ceiling', () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    render(<Skeleton loading onTimeout={onTimeout}>x</Skeleton>);
    vi.advanceTimersByTime(SKELETON_MAX_MS);
    expect(onTimeout).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('shimmer becomes a flat block under reduced motion', () => {
    setReducedMotion(true);
    const { container } = render(<Skeleton loading>x</Skeleton>);
    expect(container.querySelector('.vyra-skeleton')).toHaveAttribute('data-shimmer', 'flat');
  });
});

describe('AC-4 / AC-5 — empty states (§19)', () => {
  it('declares the four kinds', () => {
    expect([...EMPTY_KINDS]).toEqual(['first-run', 'filtered', 'absent-by-design', 'restricted']);
  });

  it('first-run carries exactly one primary action', () => {
    render(
      <EmptyState kind="first-run" title="Nenhuma solicitação ainda"
        body="Crie a primeira para começar." primaryAction={<Button>Criar</Button>} />,
    );
    expect(screen.getByRole('button', { name: 'Criar' })).toBeInTheDocument();
  });

  it('filtered offers clear-filters', async () => {
    const onClearFilters = vi.fn();
    render(
      <EmptyState kind="filtered" title="Nada corresponde a estes filtros"
        body="Ajuste os filtros para ver mais." onClearFilters={onClearFilters} />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('absent-by-design and restricted carry no action at all', () => {
    const { rerender } = render(
      <EmptyState kind="absent-by-design" title="Sem publicações neste canal"
        body="Este canal não recebe publicações." />,
    );
    expect(screen.queryByRole('button')).toBeNull();

    rerender(
      <EmptyState kind="restricted" title="Conteúdo restrito"
        body="Este conteúdo não está disponível." />,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('generic copy fails the copy lint', () => {
    expect(() =>
      render(<EmptyState kind="restricted" title="No data" body="x" />),
    ).toThrow(/generic empty-state copy/);
  });

  it('the mark is a geometric composition, never a raster or 3D asset', () => {
    const { container } = render(
      <EmptyState kind="restricted" title="Conteúdo restrito" body="x" />,
    );
    const mark = container.querySelector('[data-mark]')!;
    expect(mark.tagName.toLowerCase()).toBe('svg');
    expect(mark).toHaveAttribute('data-mark', 'geometric');
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('AC-6 — five error scopes with the §20.2 anatomy', () => {
  it('declares the five scopes', () => {
    expect([...ERROR_SCOPES]).toEqual(['field', 'form', 'region', 'page', 'global']);
  });

  it('renders what happened, what to do, the code chip and the correlation id', () => {
    render(<ErrorState scope="page" code="provider_unavailable" correlationId="corr-77" />);
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('[data-what-happened]')).toBeTruthy();
    expect(alert.querySelector('[data-what-to-do]')).toBeTruthy();
    expect(screen.getByText('provider_unavailable')).toHaveAttribute('data-code-chip');
    expect(screen.getByRole('button', { name: 'corr-77' })).toBeInTheDocument();
  });

  it('offers retry only where a retry is safe', () => {
    expect(retryIsSafe('provider_unavailable', false)).toBe(true);
    expect(retryIsSafe('rate_limited', false)).toBe(true);
    // Not transient: retrying will fail identically.
    expect(retryIsSafe('forbidden', false)).toBe(false);
    expect(retryIsSafe('validation_failed', false)).toBe(false);
  });

  it('a write retries only with its original Idempotency-Key', () => {
    expect(retryIsSafe('provider_unavailable', true)).toBe(false);
    expect(retryIsSafe('provider_unavailable', true, 'idem-key-abc12345')).toBe(true);
  });

  it('does not render a retry button when retry is unsafe', () => {
    render(<ErrorState scope="form" code="provider_unavailable" isWrite onRetry={() => {}} />);
    expect(screen.queryByRole('button', { name: /Tentar/ })).toBeNull();
  });
});

describe('AC-7 — not_found and forbidden render byte-identically (§20.3)', () => {
  it('the two renders are equal', () => {
    const { container: notFound } = render(<ErrorState scope="page" code="not_found" />);
    const { container: forbidden } = render(<ErrorState scope="page" code="forbidden" />);
    expect(forbidden.innerHTML).toBe(notFound.innerHTML);
  });

  it('forbidden discloses nothing about what the session lacks', () => {
    render(<ErrorState scope="page" code="forbidden" />);
    const text = screen.getByRole('alert').textContent ?? '';
    for (const leak of ['permiss', 'forbidden', 'acesso negado', 'role', 'tenant']) {
      expect(text.toLowerCase(), `must not disclose "${leak}"`).not.toContain(leak);
    }
  });

  it('the code chip does not leak forbidden either', () => {
    render(<ErrorState scope="page" code="forbidden" />);
    expect(screen.getByText('not_found')).toBeInTheDocument();
    expect(screen.queryByText('forbidden')).toBeNull();
  });
});

describe('accessibility', () => {
  it.each([
    ['EmptyState', <EmptyState key="e" kind="restricted" title="Conteúdo restrito" body="x" />],
    ['ErrorState', <ErrorState key="r" scope="page" code="not_found" />],
    ['Skeleton', <Skeleton key="s" loading>x</Skeleton>],
  ])('%s has no serious or critical violation', async (_n, element) => {
    const { container } = render(element);
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ANNOUNCEMENT_COALESCE_MS, Banner, TOAST_DURATION_MS, TOAST_PROHIBITIONS,
  TOAST_STACK_LIMIT, TOAST_WITH_ACTION_DURATION_MS, ToastProvider, useToasts,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';

/** P18.12 — feedback primitives (§17). */

function Pusher({ onReady }: { onReady: (api: ReturnType<typeof useToasts>) => void }) {
  const api = useToasts();
  onReady(api);
  return null;
}

/** The toast viewport, once React has flushed the push. */
async function waitForViewport(container: HTMLElement): Promise<HTMLElement> {
  return waitFor(() => {
    const viewport = container.querySelector('.vyra-toast-viewport');
    if (!viewport || viewport.querySelectorAll('.vyra-toast').length === 0) {
      throw new Error('no toast yet');
    }
    return viewport as HTMLElement;
  });
}

function harness(now?: () => number) {
  let api!: ReturnType<typeof useToasts>;
  const utils = render(
    <ToastProvider now={now}>
      <Pusher onReady={(a) => { api = a; }} />
    </ToastProvider>,
  );
  return { ...utils, get api() { return api; } };
}

describe('AC-1 — placement, stacking limit and durations (§17.1)', () => {
  it('default duration is 5s, 8s with an action', () => {
    expect(TOAST_DURATION_MS).toBe(5_000);
    expect(TOAST_WITH_ACTION_DURATION_MS).toBe(8_000);
  });

  it('shows at most three toasts, then +n more', async () => {
    const h = harness();
    for (let i = 0; i < 5; i += 1) h.api.push({ tone: 'neutral', message: `m${i}` });
    await screen.findByText('+2');

    // Scoped to the viewport: the live region legitimately mirrors a message
    // too, so a document-wide query would double-count it.
    const viewport = h.container.querySelector('.vyra-toast-viewport')!;
    expect(within(viewport as HTMLElement).getAllByText(/^m\d$/)).toHaveLength(TOAST_STACK_LIMIT);
    expect(screen.getByText('+2')).toHaveAttribute('data-overflow', '2');
  });

  it('errors are sticky until dismissed', async () => {
    const h = harness();
    h.api.push({ tone: 'error', message: 'failed' });
    const viewport = await waitForViewport(h.container);
    const toast = within(viewport).getByText('failed');
    expect(toast.closest('.vyra-toast')).toHaveAttribute('data-sticky', 'true');
  });

  it('a non-error toast carries its duration', async () => {
    const h = harness();
    h.api.push({ tone: 'success', message: 'saved' });
    const viewport = await waitForViewport(h.container);
    const toast = within(viewport).getByText('saved');
    expect(toast.closest('.vyra-toast')).toHaveAttribute('data-duration', '5000');
  });

  it('can be dismissed', async () => {
    const user = userEvent.setup();
    const h = harness();
    h.api.push({ tone: 'neutral', message: 'hello' });
    const viewport = await waitForViewport(h.container);
    await user.click(within(viewport).getByRole('button', { name: 'Fechar' }));
    expect(within(viewport).queryByText('hello')).toBeNull();
  });
});

describe('AC-2 — the §17.2 prohibitions are enforced by the API', () => {
  const source = readFileSync(join(process.cwd(), 'packages/ui/src/feedback/feedback.tsx'), 'utf8');

  it('names the four prohibitions', () => {
    expect([...TOAST_PROHIBITIONS]).toEqual([
      'validation-error', 'confirm-cancel-pair', 'required-to-proceed', 'destructive-confirmation',
    ]);
  });

  /** The interface body only — the surrounding prose names the prohibitions. */
  const shape = (() => {
    const start = source.indexOf('export interface ToastInput {');
    return source.slice(start, source.indexOf('}', start));
  })();

  it('ToastInput has no variant that renders a validation error', () => {
    expect(shape).not.toMatch(/variant/);
    expect(shape).not.toMatch(/validation/);
  });

  it('has no confirm/cancel pair and no required-to-proceed flag', () => {
    expect(shape).not.toMatch(/confirm|cancel|requiredToProceed/i);
    // A single optional action is the whole surface — there is nowhere to put
    // a second button, so a destructive confirmation cannot be expressed.
    expect(shape).toMatch(/action\?: ToastAction/);
  });
});

describe('AC-3 — three banner levels (§17.3)', () => {
  it.each(['region', 'page', 'global'] as const)('%s banner renders with tone and message', (scope) => {
    render(<Banner scope={scope} tone="warning" message="Heads up" />);
    const banner = screen.getByText('Heads up').closest('.vyra-banner')!;
    expect(banner).toHaveAttribute('data-scope', scope);
    expect(banner).toHaveAttribute('data-tone', 'warning');
  });

  it('an error banner is announced assertively', () => {
    render(<Banner scope="page" tone="error" message="Broken" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Broken');
  });

  it('supports an optional action and dismissal', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    render(
      <Banner scope="global" tone="neutral" message="Note"
        action={{ label: 'View', onAction }} onDismiss={onDismiss} />,
    );
    await user.click(screen.getByRole('button', { name: 'View' }));
    await user.click(screen.getByRole('button', { name: 'Dispensar' }));
    expect(onAction).toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe('AC-4 — the live-region service (§17.4)', () => {
  it('exposes a polite region and an assertive one', () => {
    const { container } = harness();
    expect(container.querySelector('[data-live="polite"]')).toHaveAttribute('aria-live', 'polite');
    expect(container.querySelector('[data-live="assertive"]')).toHaveAttribute('role', 'alert');
  });

  it('mirrors every toast into the live region', async () => {
    const h = harness();
    h.api.push({ tone: 'success', message: 'Publicado' });
    await waitForViewport(h.container);
    expect(h.container.querySelector('[data-live="polite"]')).toHaveTextContent('Publicado');
  });

  it('coalesces to at most one announcement every 10 seconds', async () => {
    let clock = 0;
    const h = harness(() => clock);
    act(() => {
      h.api.push({ tone: 'neutral', message: 'one' });
      h.api.push({ tone: 'neutral', message: 'two' });
    });
    await waitFor(() => expect(h.api.announcements.length).toBeGreaterThan(0));
    expect(h.api.announcements, 'the second is inside the window').toHaveLength(1);

    clock += ANNOUNCEMENT_COALESCE_MS;
    act(() => { h.api.push({ tone: 'neutral', message: 'three' }); });
    await waitFor(() => expect(h.api.announcements).toHaveLength(2));
  });

  it('an error always announces, regardless of the window', async () => {
    const clock = 0;
    const h = harness(() => clock);
    act(() => {
      h.api.push({ tone: 'neutral', message: 'one' });
      h.api.push({ tone: 'error', message: 'broke' });
    });
    await waitFor(() => expect(h.api.announcements).toContain('broke'));
  });
});

describe('AC-5 — undo is only for reversible actions', () => {
  const source = readFileSync(join(process.cwd(), 'packages/ui/src/feedback/feedback.tsx'), 'utf8');

  it('the undo variant requires reversible: true', () => {
    expect(source).toMatch(/kind: 'undo';[^}]*reversible: true/);
  });

  it('renders an undo action', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const h = harness();
    h.api.push({
      tone: 'success', message: 'Arquivado',
      action: { kind: 'undo', label: 'Desfazer', reversible: true, onAction },
    });
    const viewport = await waitForViewport(h.container);
    await user.click(within(viewport).getByRole('button', { name: 'Desfazer' }));
    expect(onAction).toHaveBeenCalled();
  });
});

describe('accessibility', () => {
  it('a banner has no serious or critical violation', async () => {
    const { container } = render(<Banner scope="page" tone="warning" message="Heads up" />);
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});

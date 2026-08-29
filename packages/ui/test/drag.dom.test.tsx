import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  DragIntentProvider, Draggable, DropTarget, cycleToValidTarget, TOUCH_LONG_PRESS_MS,
  type DragTarget,
} from '../src/interaction/index';
import { setReducedMotion } from './support/setup';

/** P19.08 — drag-and-drop interaction primitives with keyboard equivalence. */

const targets: DragTarget[] = [
  { id: 'requested', label: 'Solicitado', valid: false, invalidReason: 'Estado incompatível' },
  { id: 'review', label: 'Revisão', valid: true },
  { id: 'production', label: 'Produção', valid: false, invalidReason: 'Estado incompatível' },
  { id: 'ready', label: 'Pronto', valid: true },
];

function Board({ onMoveIntent, targetList = targets }: { onMoveIntent: (item: string, from: string, to: string) => Promise<boolean>; targetList?: DragTarget[] }) {
  return (
    <DragIntentProvider targets={targetList} onMoveIntent={onMoveIntent}>
      {targetList.map((t) => (
        <DropTarget key={t.id} target={t}>
          <span>{t.label}</span>
          {t.id === 'review' && <Draggable id="card-1" currentTargetId="review" draggable>Card 1</Draggable>}
        </DropTarget>
      ))}
    </DragIntentProvider>
  );
}

describe('drag-intent — pure cycling logic', () => {
  it('cycleToValidTarget skips invalid targets and wraps', () => {
    // review(1, valid) -> ready(3, valid), skipping production(2, invalid)
    expect(cycleToValidTarget(targets, 1, 1)).toBe(3);
    // ready(3) -> review(1), skipping requested(0, invalid) via wraparound
    expect(cycleToValidTarget(targets, 3, 1)).toBe(1);
  });

  it('returns the starting index unchanged when no target is valid', () => {
    const allInvalid = targets.map((t) => ({ ...t, valid: false }));
    expect(cycleToValidTarget(allInvalid, 0, 1)).toBe(0);
  });
});

describe('AC-3 — keyboard equivalence is complete', () => {
  it('EX-P19-07 — Space lifts, arrows cycle valid targets only, Space drops, each step announced', async () => {
    const user = userEvent.setup();
    const onMoveIntent = vi.fn().mockResolvedValue(true);
    render(<Board onMoveIntent={onMoveIntent} />);
    const card = screen.getByRole('button', { name: /card 1|Card 1/i, hidden: true }) ?? screen.getByText('Card 1');
    (screen.getByText('Card 1').closest('[role="button"]') as HTMLElement).focus();

    await user.keyboard(' '); // lift
    expect(document.querySelector('.vyra-drag-live-region')?.textContent).toMatch(/card-1/);

    await user.keyboard('{ArrowRight}'); // review -> ready, skipping production
    expect(document.querySelector('.vyra-drag-live-region')?.textContent).toContain('Pronto');
    expect(document.querySelector('[data-drop-target="ready"]')?.getAttribute('data-over')).toBe('true');
    expect(document.querySelector('[data-drop-target="production"]')?.getAttribute('data-over')).toBeNull();

    await user.keyboard(' '); // drop
    expect(onMoveIntent).toHaveBeenCalledWith('card-1', 'review', 'ready');
    void card;
  });

  it('Escape cancels without committing a move', async () => {
    const user = userEvent.setup();
    const onMoveIntent = vi.fn().mockResolvedValue(true);
    render(<Board onMoveIntent={onMoveIntent} />);
    (screen.getByText('Card 1').closest('[role="button"]') as HTMLElement).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{Escape}');
    expect(onMoveIntent).not.toHaveBeenCalled();
    expect(document.querySelector('.vyra-drag-live-region')?.textContent).toMatch(/[Cc]ancel/);
  });
});

describe('AC-4 — reversible optimism: a server refusal reverts and raises a region error', () => {
  it('EX-P19-08 — a refused drop shows a region-level error, never a toast', async () => {
    const user = userEvent.setup();
    const onMoveIntent = vi.fn().mockResolvedValue(false);
    render(<Board onMoveIntent={onMoveIntent} />);
    (screen.getByText('Card 1').closest('[role="button"]') as HTMLElement).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(onMoveIntent).toHaveBeenCalled();
    const error = await screen.findByRole('alert');
    expect(error.className).toContain('vyra-error-region');
  });

  it('an accepted drop raises no error', async () => {
    const user = userEvent.setup();
    const onMoveIntent = vi.fn().mockResolvedValue(true);
    render(<Board onMoveIntent={onMoveIntent} />);
    (screen.getByText('Card 1').closest('[role="button"]') as HTMLElement).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('AC-5 — a non-draggable item states why on grab attempt', () => {
  it('EX-P19-23 — the reason is announced, not a silent refusal', async () => {
    const user = userEvent.setup();
    function NonDraggableBoard() {
      return (
        <DragIntentProvider targets={targets} onMoveIntent={async () => true}>
          <Draggable id="locked" currentTargetId="review" draggable={false} nonDraggableReason="Aguardando aprovação">
            Locked card
          </Draggable>
        </DragIntentProvider>
      );
    }
    render(<NonDraggableBoard />);
    const card = screen.getByText('Locked card').closest('[role="button"]') as HTMLElement;
    card.focus();
    await user.keyboard(' ');
    expect(document.querySelector('.vyra-drag-live-region')?.textContent).toContain('Aguardando aprovação');
  });

  it('a non-draggable item is marked aria-disabled', () => {
    render(
      <DragIntentProvider targets={targets} onMoveIntent={async () => true}>
        <Draggable id="locked" currentTargetId="review" draggable={false} nonDraggableReason="x">Locked</Draggable>
      </DragIntentProvider>,
    );
    expect(screen.getByText('Locked').closest('[role="button"]')?.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('AC-6 — touch long-press and reduced motion', () => {
  it('the pointer sensor requires a 200ms activation delay', () => {
    expect(TOUCH_LONG_PRESS_MS).toBe(200);
  });

  it('keyboard drag and drop behaviour is unchanged under reduced motion', async () => {
    setReducedMotion(true);
    const user = userEvent.setup();
    const onMoveIntent = vi.fn().mockResolvedValue(true);
    render(<Board onMoveIntent={onMoveIntent} />);
    (screen.getByText('Card 1').closest('[role="button"]') as HTMLElement).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(onMoveIntent).toHaveBeenCalledWith('card-1', 'review', 'ready');
  });
});

describe('AC-1 — valid targets are supplied by the caller as data, never derived', () => {
  it('DropTarget renders the invalid reason as a title, and marks data-valid=false', () => {
    render(
      <DragIntentProvider targets={targets} onMoveIntent={async () => true}>
        <DropTarget target={targets[0]!}>x</DropTarget>
      </DragIntentProvider>,
    );
    const el = document.querySelector('[data-drop-target="requested"]');
    expect(el?.getAttribute('data-valid')).toBe('false');
    expect(el?.getAttribute('title')).toBe('Estado incompatível');
  });
});

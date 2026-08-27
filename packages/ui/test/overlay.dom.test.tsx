import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  BOTTOM_SHEET_MAX_VH, Button, DIALOG_WIDTHS, DRAWER_WIDTHS, Overlay,
  OverlayProvider, POPOVER_MAX_WIDTH, SCRIM_BLUR_PX, SCRIM_COLOUR, TextInput,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';
import { setReducedMotion } from './support/setup';

/** P18.11 — overlay primitives (§16). */

function Harness({ singleFieldForm = false, destructive = false }) {
  const [open, setOpen] = useState(false);
  return (
    <OverlayProvider>
      <Button onClick={() => setOpen(true)}>Open</Button>
      <Overlay
        kind="dialog" open={open} onClose={() => setOpen(false)}
        title="Confirm publication" singleFieldForm={singleFieldForm} destructive={destructive}
        footer={<Button onClick={() => setOpen(false)}>Cancel</Button>}
      >
        <TextInput label="Reason" />
      </Overlay>
    </OverlayProvider>
  );
}

describe('AC-1 — five primitives with the §16.1 widths', () => {
  it('declares the dialog, drawer, sheet and popover sizes', () => {
    expect(Object.values(DIALOG_WIDTHS)).toEqual([440, 560, 720]);
    expect(Object.values(DRAWER_WIDTHS)).toEqual([480, 640, 840]);
    expect(BOTTOM_SHEET_MAX_VH).toBe(92);
    expect(POPOVER_MAX_WIDTH).toBe(360);
  });

  it.each(['dialog', 'drawer', 'bottom-sheet', 'popover', 'tooltip'] as const)(
    '%s renders', (kind) => {
      render(
        <OverlayProvider>
          <Overlay kind={kind} open onClose={() => {}} title="T">body</Overlay>
        </OverlayProvider>,
      );
      expect(screen.getByText('body')).toBeInTheDocument();
    },
  );

  it('a dialog carries its declared width', () => {
    render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={() => {}} title="T" size="lg">b</Overlay>
      </OverlayProvider>,
    );
    expect(screen.getByRole('dialog')).toHaveAttribute('data-width', '720');
  });
});

describe('AC-2 — no stacking: replace and restore', () => {
  function StackHarness() {
    const [drawer, setDrawer] = useState(true);
    const [dialog, setDialog] = useState(false);
    return (
      <OverlayProvider>
        <Overlay kind="drawer" open={drawer} onClose={() => setDrawer(false)} title="Item drawer">
          <Button onClick={() => setDialog(true)}>Escalate</Button>
        </Overlay>
        <Overlay kind="dialog" open={dialog} onClose={() => setDialog(false)} title="Confirm escalation"
          footer={<Button onClick={() => setDialog(false)}>Done</Button>} />
      </OverlayProvider>
    );
  }

  it('a dialog opened from a drawer REPLACES it', async () => {
    const user = userEvent.setup();
    render(<StackHarness />);
    expect(screen.getByRole('dialog', { name: 'Item drawer' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Escalate' }));

    expect(screen.getByRole('dialog', { name: 'Confirm escalation' })).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Item drawer' }),
      'only one modal may be on screen at a time',
    ).toBeNull();
  });

  it('and RESTORES it on close', async () => {
    const user = userEvent.setup();
    render(<StackHarness />);
    await user.click(screen.getByRole('button', { name: 'Escalate' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: 'Item drawer' })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('dialog', { name: 'Confirm escalation' })).toBeNull();
  });

  it('never shows two modals at once', async () => {
    const user = userEvent.setup();
    render(<StackHarness />);
    await user.click(screen.getByRole('button', { name: 'Escalate' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});

describe('AC-3 — focus moves in, is trapped, and returns', () => {
  it('focus moves to the heading, not the first field', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('heading', { name: 'Confirm publication' })).toHaveFocus();
  });

  it('focus moves to the field when it is a single-field form', async () => {
    const user = userEvent.setup();
    render(<Harness singleFieldForm />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByLabelText('Reason')).toHaveFocus();
  });

  it('focus is trapped inside a modal container', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    // Tab from the last focusable wraps to the first.
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    await user.tab();
    expect(screen.getByLabelText('Reason')).toHaveFocus();
  });

  it('focus RETURNS to the invoking element on close', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(opener).toHaveFocus();
  });
});

describe('AC-4 — Escape, dirty forms and sticky chrome', () => {
  it('Escape closes', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a dirty form prompts instead of discarding', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onRequestDiscard = vi.fn();
    render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={onClose} title="T" isDirty
          onRequestDiscard={onRequestDiscard}>b</Overlay>
      </OverlayProvider>,
    );
    await user.keyboard('{Escape}');
    expect(onRequestDiscard).toHaveBeenCalled();
    expect(onClose, 'must not discard silently').not.toHaveBeenCalled();
  });

  it('header and footer are sticky; only the body scrolls', () => {
    render(
      <OverlayProvider>
        <Overlay kind="drawer" open onClose={() => {}} title="T" footer={<span>f</span>}>b</Overlay>
      </OverlayProvider>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('header')).toHaveAttribute('data-sticky', 'true');
    expect(dialog.querySelector('footer')).toHaveAttribute('data-sticky', 'true');
    expect(dialog.querySelector('.vyra-overlay-body')).toHaveAttribute('data-scroll', 'y');
  });
});

describe('AC-5 / AC-6 — URL parameter and destructive treatment', () => {
  it('a drawer representing an object carries its URL parameter', () => {
    render(
      <OverlayProvider>
        <Overlay kind="drawer" open onClose={() => {}} title="Item" urlParam="itemId">b</Overlay>
      </OverlayProvider>,
    );
    expect(screen.getByRole('dialog')).toHaveAttribute('data-url-param', 'itemId');
  });

  it('a destructive dialog uses e5', () => {
    render(<Harness destructive />);
    render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={() => {}} title="Delete" destructive>b</Overlay>
      </OverlayProvider>,
    );
    expect(screen.getAllByRole('dialog')[0]).toHaveAttribute('data-elevation', 'e5');
  });

  it('a destructive dialog never focuses the destructive control by default', async () => {
    const user = userEvent.setup();
    render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={() => {}} title="Delete this item" destructive
          footer={<Button variant="destructive">Delete</Button>}>
          This cannot be undone.
        </Overlay>
      </OverlayProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Delete this item' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveFocus();
    await user.keyboard('{Escape}');
  });
});

describe('AC-7 — the scrim', () => {
  it('is rgba(4,5,6,.72) with at most 8px blur', () => {
    expect(SCRIM_COLOUR).toBe('rgba(4,5,6,.72)');
    expect(SCRIM_BLUR_PX).toBeLessThanOrEqual(8);
  });

  it('fades at dur-base and collapses under reduced motion', () => {
    const { container, unmount } = render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={() => {}} title="T">b</Overlay>
      </OverlayProvider>,
    );
    expect(container.querySelector('[data-scrim]')).toHaveAttribute('data-duration', '180');
    unmount();

    setReducedMotion(true);
    const { container: reduced } = render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={() => {}} title="T">b</Overlay>
      </OverlayProvider>,
    );
    expect(reduced.querySelector('[data-scrim]')).toHaveAttribute('data-duration', '1');
  });

  it('a non-modal overlay has no scrim', () => {
    const { container } = render(
      <OverlayProvider>
        <Overlay kind="popover" open onClose={() => {}} title="T">b</Overlay>
      </OverlayProvider>,
    );
    expect(container.querySelector('[data-scrim]')).toBeNull();
  });
});

describe('accessibility', () => {
  it('a dialog has no serious or critical violation', async () => {
    const { container } = render(
      <OverlayProvider>
        <Overlay kind="dialog" open onClose={() => {}} title="Confirm">
          <TextInput label="Reason" />
        </Overlay>
      </OverlayProvider>,
    );
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});

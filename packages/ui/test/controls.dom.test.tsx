import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  BUTTON_VARIANTS, Button, CONTROL_STATES, Checkbox, Combobox, RadioGroup,
  SegmentedControl, Select, Slider, Switch, TEXTAREA_MAX_ROWS, TEXTAREA_MIN_ROWS,
  TextArea, TextInput, resolveVisualState,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';

/** P18.08 — core control primitives (§13). */

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Bravo' },
  { value: 'c', label: 'Charlie' },
];

describe('AC-1 — the control set exists and is owned in-repo', () => {
  it('button ships all four variants', () => {
    expect([...BUTTON_VARIANTS]).toEqual(['primary', 'secondary', 'ghost', 'destructive']);
    for (const variant of BUTTON_VARIANTS) {
      const { unmount } = render(<Button variant={variant}>Go</Button>);
      expect(screen.getByRole('button', { name: 'Go' })).toHaveAttribute('data-variant', variant);
      unmount();
    }
  });

  it('every control renders with a programmatic label', () => {
    render(
      <>
        <TextInput label="Objective" />
        <TextArea label="Guidance" />
        <Select label="Channel" options={OPTIONS} />
        <Checkbox label="Agree" />
        <RadioGroup legend="Priority" name="p" options={OPTIONS} />
        <Switch label="Live" checked={false} onChange={() => {}} />
        <Slider label="Volume" min={0} max={10} value={5} onChange={() => {}} />
        <SegmentedControl label="View" options={OPTIONS} value="a" onChange={() => {}} />
        <Combobox label="Campaign" options={OPTIONS} onChange={() => {}} />
      </>,
    );
    expect(screen.getByLabelText('Objective')).toBeInTheDocument();
    expect(screen.getByLabelText('Guidance')).toBeInTheDocument();
    expect(screen.getByLabelText('Channel')).toBeInTheDocument();
    expect(screen.getByLabelText('Agree')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Priority' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Live' })).toBeInTheDocument();
    expect(screen.getByLabelText('Volume')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Campaign' })).toBeInTheDocument();
  });
});

describe('AC-2 — the eight §13.2 states, with filled identical to rest', () => {
  it('declares all eight', () => {
    expect([...CONTROL_STATES]).toEqual([
      'rest', 'hover', 'focus', 'filled', 'invalid', 'disabled', 'read-only', 'loading',
    ]);
  });

  it('a value is not a state: filled resolves to rest', () => {
    expect(resolveVisualState('filled')).toBe('rest');
    expect(resolveVisualState('invalid')).toBe('invalid');
  });

  it('an invalid input is marked aria-invalid and describes its error', async () => {
    render(<TextInput label="Objective" error="Objective is required" />);
    const input = screen.getByLabelText('Objective');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Objective is required');
    expect(input).toHaveAccessibleDescription(/required/);
  });

  it('a loading button is aria-busy', () => {
    render(<Button loading>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-busy', 'true');
  });

  it('a read-only input reports read-only, not disabled', () => {
    render(<TextInput label="Id" readOnly value="abc" onChange={() => {}} />);
    expect(screen.getByLabelText('Id')).toHaveAttribute('data-state', 'read-only');
  });
});

describe('AC-3 — keyboard operability and DOM order', () => {
  it('tabs through controls in DOM order', async () => {
    const user = userEvent.setup();
    render(
      <>
        <TextInput label="First" />
        <TextInput label="Second" />
        <Button>Third</Button>
      </>,
    );
    await user.tab();
    expect(screen.getByLabelText('First')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('Second')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Third' })).toHaveFocus();
  });

  it('a switch toggles with the keyboard', async () => {
    const user = userEvent.setup();
    let checked = false;
    const { rerender } = render(
      <Switch label="Live" checked={checked} onChange={(v) => { checked = v; }} />,
    );
    await user.tab();
    expect(screen.getByRole('switch')).toHaveFocus();
    await user.keyboard(' ');
    expect(checked).toBe(true);
    rerender(<Switch label="Live" checked={checked} onChange={() => {}} />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });

  it('a segmented control is a single tab stop with arrow-key movement', async () => {
    const user = userEvent.setup();
    let value = 'a';
    const { rerender } = render(
      <SegmentedControl label="View" options={OPTIONS} value={value}
        onChange={(v) => { value = v; }} />,
    );
    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');

    tabs[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(value).toBe('b');

    rerender(
      <SegmentedControl label="View" options={OPTIONS} value={value}
        onChange={(v) => { value = v; }} />,
    );
    // Re-focus the now-selected tab: a rerender replaces the DOM node, and the
    // roving tabindex means only the selected tab is focusable.
    screen.getAllByRole('tab').find((t) => t.getAttribute('tabindex') === '0')!.focus();
    await user.keyboard('{End}');
    expect(value).toBe('c');
  });

  it('a combobox arrows through options without losing input focus', async () => {
    const user = userEvent.setup();
    let picked = '';
    render(<Combobox label="Campaign" options={OPTIONS} onChange={(v) => { picked = v; }} />);
    const input = screen.getByRole('combobox', { name: 'Campaign' });

    await user.click(input);
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-activedescendant');

    await user.keyboard('{Enter}');
    expect(picked).toBe('b');
  });

  it('Escape closes the combobox list', async () => {
    const user = userEvent.setup();
    render(<Combobox label="Campaign" options={OPTIONS} onChange={() => {}} />);
    const input = screen.getByRole('combobox');
    await user.click(input);
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('no control removes its focus ring', () => {
    const { container } = render(
      <>
        <Button>Go</Button>
        <TextInput label="X" />
      </>,
    );
    expect(container.innerHTML).not.toContain('outline: none');
    expect(container.innerHTML).not.toContain('outline:none');
  });
});

describe('AC-4 — a disabled control that carries information is discoverable', () => {
  it('is focusable-but-aria-disabled with a described reason (§23.3)', async () => {
    const user = userEvent.setup();
    render(<Button disabled disabledReason="Connect a channel first">Publish</Button>);
    const button = screen.getByRole('button', { name: 'Publish' });

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    await user.tab();
    expect(button, 'a keyboard user must be able to reach it to learn why').toHaveFocus();
    expect(button).toHaveAccessibleDescription('Connect a channel first');
  });

  it('a control with no reason is hard-disabled rather than a silent dead end', () => {
    render(<Button disabled>Publish</Button>);
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('applies to checkbox and switch alike', () => {
    render(
      <>
        <Checkbox label="Agree" disabled disabledReason="Sign in first" />
        <Switch label="Live" checked={false} onChange={() => {}} disabled disabledReason="No plan" />
      </>,
    );
    expect(screen.getByLabelText('Agree')).toHaveAccessibleDescription('Sign in first');
    expect(screen.getByRole('switch')).toHaveAccessibleDescription('No plan');
  });
});

describe('AC-5 — height from the density token; textarea grows 3 -> 12', () => {
  it('control height comes from --vyra-control-h, never a literal', () => {
    render(<Button>Go</Button>);
    expect(screen.getByRole('button').style.height).toBe('var(--vyra-control-h)');
  });

  it('textarea starts at 3 rows', () => {
    render(<TextArea label="Guidance" />);
    expect(screen.getByLabelText('Guidance')).toHaveAttribute('rows', '3');
  });

  it('auto-grows to 12 rows, then scrolls rather than growing further', async () => {
    const user = userEvent.setup();
    render(<TextArea label="Guidance" />);
    const textarea = screen.getByLabelText('Guidance');

    await user.click(textarea);
    await user.paste(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n'));

    expect(textarea).toHaveAttribute('rows', String(TEXTAREA_MAX_ROWS));
    expect(textarea).toHaveAttribute('data-min-rows', String(TEXTAREA_MIN_ROWS));
  });
});

describe('AC-6 — axe: zero serious or critical violations per primitive', () => {
  it.each([
    ['Button', <Button key="b">Go</Button>],
    ['TextInput', <TextInput key="t" label="Objective" />],
    ['TextArea', <TextArea key="ta" label="Guidance" />],
    ['Select', <Select key="s" label="Channel" options={OPTIONS} />],
    ['Checkbox', <Checkbox key="c" label="Agree" />],
    ['RadioGroup', <RadioGroup key="r" legend="Priority" name="p" options={OPTIONS} />],
    ['Switch', <Switch key="sw" label="Live" checked={false} onChange={() => {}} />],
    ['Slider', <Slider key="sl" label="Volume" min={0} max={10} value={5} onChange={() => {}} />],
    ['SegmentedControl', <SegmentedControl key="sc" label="View" options={OPTIONS} value="a" onChange={() => {}} />],
    ['Combobox', <Combobox key="cb" label="Campaign" options={OPTIONS} onChange={() => {}} />],
  ])('%s has no serious or critical violation', async (_name, element) => {
    const { container } = render(element);
    const violations = await seriousAxeViolations(container);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  }, 30_000);

  it('name/role/value snapshot for the switch', () => {
    render(<Switch label="Live" checked onChange={() => {}} />);
    const node = screen.getByRole('switch', { name: 'Live' });
    expect({
      role: node.getAttribute('role'),
      name: node.getAttribute('aria-label'),
      value: node.getAttribute('aria-checked'),
    }).toEqual({ role: 'switch', name: 'Live', value: 'true' });
  });

  it('name/role/value snapshot for the slider', () => {
    render(<Slider label="Volume" min={0} max={10} value={7} onChange={() => {}} />);
    const node = screen.getByLabelText('Volume');
    expect({
      role: node.getAttribute('type'),
      valuenow: node.getAttribute('aria-valuenow'),
      valuemax: node.getAttribute('aria-valuemax'),
    }).toEqual({ role: 'range', valuenow: '7', valuemax: '10' });
  });
});

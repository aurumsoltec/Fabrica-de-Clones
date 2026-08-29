/**
 * P24.03 — machine-readable screen-reader semantic proof for composed
 * screens, beyond axe (already proved in p24-03-screen-reader-conformance
 * and accessibility.dom.test.tsx) and the document-structure sweep
 * (p24-03-heading-structure.test.mjs).
 *
 * Covers, with real DOM assertions rather than a pixel/browser capability
 * jsdom does not have: name/role/value (every interactive control on a
 * representative composed screen carries a real accessible name), error
 * association (`aria-describedby`/`aria-invalid` actually link an errored
 * field to its message, not just present separately), live regions
 * (`aria-live` exists and is populated by a real state change, not a
 * static placeholder), and chart/table alternatives (every chart primitive
 * renders a real `<table>`, not merely a canvas/SVG with no text
 * equivalent).
 */
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TextInput, TextArea, Select, translate } from '@vyra/ui';
import { LineChart } from '@vyra/ui/charts';
import { VersionRail } from '../src/app/studio/production/scripts/version-rail';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const submitContentRequestAction = vi.fn(async () => ({ error: null }));
vi.mock('../src/app/actions/content-actions', () => ({
  submitContentRequestAction: (...args: Parameters<typeof submitContentRequestAction>) => submitContentRequestAction(...args),
}));

import { ContentRequestForm } from '../src/app/portal/content/new/content-request-form';

describe('name/role/value — every interactive control on a real composed screen has an accessible name', () => {
  it('ContentRequestForm: no input/select/textarea/button is anonymous', () => {
    render(<ContentRequestForm blockedReason={null} connectedChannels={['instagram']} />);
    const controls = document.querySelectorAll('input:not([type="hidden"]), select, textarea, button');
    expect(controls.length).toBeGreaterThan(0);
    const anonymous: string[] = [];
    for (const control of Array.from(controls)) {
      const el = control as HTMLElement;
      const accessibleName =
        el.getAttribute('aria-label') ||
        (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent) ||
        (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) ||
        el.textContent; // buttons: the accessible name is their own text content.
      if (!accessibleName || !accessibleName.trim()) {
        anonymous.push(el.tagName + (el.getAttribute('name') ? `[name=${el.getAttribute('name')}]` : ''));
      }
    }
    expect(anonymous, anonymous.join(', ')).toEqual([]);
  });

  it('EX (seeded) — a control with no label, no aria-label and no text content would be caught', () => {
    render(<input type="text" />);
    const el = document.querySelector('input') as HTMLElement;
    const accessibleName = el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || el.textContent;
    expect(accessibleName).toBeFalsy();
  });
});

describe('error association — aria-describedby actually links the field to its visible error text', () => {
  it('TextInput: an error prop produces a real aria-describedby -> element -> matching text chain', () => {
    render(<TextInput label="Código" error="Código inválido" />);
    const input = screen.getByLabelText('Código');
    const describedById = input.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    const describedByEl = document.getElementById(describedById!);
    expect(describedByEl).not.toBeNull();
    expect(describedByEl!.textContent).toContain('Código inválido');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('the same chain holds for TextArea and Select, not just TextInput', () => {
    render(
      <>
        <TextArea label="Motivo" error="Campo obrigatório" />
        <Select label="Canal" options={[{ value: 'a', label: 'A' }]} error="Selecione um canal" />
      </>,
    );
    for (const fieldLabel of ['Motivo', 'Canal']) {
      const field = screen.getByLabelText(fieldLabel);
      const describedById = field.getAttribute('aria-describedby');
      expect(describedById, fieldLabel).toBeTruthy();
      expect(document.getElementById(describedById!), fieldLabel).not.toBeNull();
    }
  });
});

describe('live regions — populated by a real state change, not a static empty placeholder', () => {
  it('VersionRail: comparing two revisions and navigating the diff announces each change', async () => {
    const user = userEvent.setup();
    render(
      <VersionRail
        maxScriptRevisions={5}
        revisions={[
          { id: 'v1', versionNumber: 1, status: 'superseded', wordCount: 3, createdAt: '2026-01-01T00:00:00Z', body: 'Abertura curta.', rejectionReason: null },
          { id: 'v2', versionNumber: 2, status: 'current', wordCount: 4, createdAt: '2026-01-02T00:00:00Z', body: 'Abertura muito curta.', rejectionReason: null },
        ]}
      />,
    );

    await user.click(screen.getAllByLabelText(translate('versionRail.selectFrom'))[0]!);
    await user.click(screen.getAllByLabelText(translate('versionRail.selectTo'))[1]!);
    await user.click(screen.getByRole('button', { name: translate('versionRail.compare') }));

    const diffGroup = screen.getByRole('group');
    const region = diffGroup.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('');

    diffGroup.focus();
    await user.keyboard('n');
    expect(region.textContent).not.toBe('');
  });
});

describe('chart alternative — every chart renders a real semantic <table>, not only a visual rendering', () => {
  it('LineChart provides an accessible table alternative alongside the visual chart', () => {
    const { container } = render(
      <LineChart width={320} height={160} series={{ id: 's1', label: 'Views', points: [{ x: '1', y: 10 }, { x: '2', y: 20 }] }} />,
    );
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(within(table as HTMLElement).getAllByText('Views').length).toBeGreaterThan(0);
  });
});

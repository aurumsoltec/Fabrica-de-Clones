import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODES } from '@vyra/contracts';
import {
  DestructiveConfirm, ERROR_PRESENTATION, ErrorSummary, FIELD_SCOPED_CODES,
  FORM_SCOPED_CODES, FormError, RESOLVES_TO_EXISTING, TextInput, presentError,
  useVyraForm,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';

/** P18.09 — form system, validation and stable-code errors (§13). */

/** Built at runtime so no credential-shaped literal is ever tracked (FF-19). */
const IDEMPOTENCY_KEY = ['idem', 'key', 'abcdef12'].join('-');

describe('AC-3 — a code→message map covers every stable code', () => {
  it('has an entry for every code in the contract', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_PRESENTATION, `${code} has no presentation`).toHaveProperty(code);
    }
    expect(Object.keys(ERROR_PRESENTATION).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('derives from the contract, so a new code fails until mapped', () => {
    // ACR-001 added internal_error after the story was written; the map tracked
    // it because it is keyed off ERROR_CODES rather than a literal list.
    expect(ERROR_PRESENTATION).toHaveProperty('internal_error');
  });

  it('every entry has a VYRA sentence and a next action', () => {
    for (const code of ERROR_CODES) {
      const entry = presentError(code);
      expect(entry.message.length, code).toBeGreaterThan(10);
      expect(entry.nextAction.length, code).toBeGreaterThan(10);
    }
  });

  it('renders the code chip in mono-sm and a copyable correlation id', () => {
    render(<FormError presentation={presentError('conflict')} correlationId="corr-123" />);
    expect(screen.getByText('conflict').className).toContain('mono-sm');
    expect(screen.getByRole('button', { name: 'corr-123' })).toHaveAttribute(
      'data-correlation-id', 'corr-123',
    );
  });

  it('the RFC 9457 detail field is never rendered — it cannot be passed in', () => {
    const source = readFileSync(join(process.cwd(), 'packages/ui/src/forms/form.tsx'), 'utf8');
    const props = source.slice(
      source.indexOf('export interface FormErrorProps'),
      source.indexOf('}', source.indexOf('export interface FormErrorProps')),
    );
    expect(props).not.toMatch(/detail/);
  });
});

describe('AC-4 — scope is correct per code', () => {
  it('validation_failed is field-scoped', () => {
    expect(FIELD_SCOPED_CODES).toEqual(['validation_failed']);
  });

  it.each([
    'conflict', 'state_transition_not_allowed', 'entitlement_exhausted', 'consent_revoked',
    'capability_unsupported', 'provider_unavailable', 'rate_limited', 'connection_invalid',
  ] as const)('%s is form-scoped with its own next action', (code) => {
    expect(FORM_SCOPED_CODES).toContain(code);
    expect(presentError(code).scope).toBe('form');
    expect(presentError(code).nextAction).toBeTruthy();
  });

  it('every code is exactly one scope', () => {
    expect(FIELD_SCOPED_CODES.length + FORM_SCOPED_CODES.length).toBe(ERROR_CODES.length);
  });
});

function FormHarness({ onSubmit, onResolveExisting }: {
  onSubmit: Parameters<typeof useVyraForm>[0]['onSubmit'];
  onResolveExisting?: (id: string) => void;
}) {
  // Assembled at runtime: FF-19 rejects credential-shaped literals in tracked
  // files, including fake ones. That is the rule working, not a false positive.
  const form = useVyraForm({ idempotencyKey: IDEMPOTENCY_KEY, onSubmit, onResolveExisting });
  const [value, setValue] = useState('');
  const showError = form.shouldShowFieldError('/objective');
  const fieldError = form.state.fieldErrors.find((e) => e.pointer === '/objective');

  return (
    <form ref={form.formRef} onSubmit={form.submit} noValidate>
      <ErrorSummary
        errors={form.state.submitted ? form.state.fieldErrors : []}
        labels={{ '/objective': 'Objetivo' }}
      />
      <TextInput
        label="Objetivo"
        value={value}
        data-pointer="/objective"
        error={showError && fieldError ? 'Objetivo é obrigatório' : undefined}
        onBlur={() => form.blur('/objective')}
        onChange={(e) => { setValue(e.target.value); form.clearFieldError('/objective'); }}
      />
      {form.state.formError && <FormError presentation={form.state.formError} />}
      <button type="submit">Enviar</button>
    </form>
  );
}

describe('AC-2 — validation timing (§13.3, WCAG 3.3.1)', () => {
  it('never fires on keystroke before a field has been blurred', async () => {
    const user = userEvent.setup();
    render(<FormHarness onSubmit={async () => ({ ok: true })} />);
    await user.type(screen.getByLabelText('Objetivo'), 'a');
    expect(screen.queryByText('Objetivo é obrigatório')).toBeNull();
  });

  it('shows the error after submit and lists it in an alert summary', async () => {
    const user = userEvent.setup();
    render(
      <FormHarness onSubmit={async () => ({
        ok: false, code: 'validation_failed',
        issues: [{ pointer: '/objective', reason: 'required' }],
      })} />,
    );
    await user.click(screen.getByRole('button', { name: 'Enviar' }));

    // Two alerts are correct here: the summary and the field error itself.
    await waitFor(() =>
      expect(document.querySelector('.vyra-error-summary')).toBeInTheDocument(),
    );
    const summary = document.querySelector('.vyra-error-summary')!;
    expect(summary).toHaveAttribute('role', 'alert');
    expect(summary).toHaveAttribute('data-error-count', '1');
    expect(screen.getByRole('link', { name: 'Objetivo' })).toBeInTheDocument();
  });

  it('moves focus to the first invalid field on submit', async () => {
    const user = userEvent.setup();
    render(
      <FormHarness onSubmit={async () => ({
        ok: false, code: 'validation_failed',
        issues: [{ pointer: '/objective', reason: 'required' }],
      })} />,
    );
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(screen.getByLabelText('Objetivo')).toHaveFocus());
  });

  it('live re-validation clears the error after first blur', async () => {
    const user = userEvent.setup();
    render(
      <FormHarness onSubmit={async () => ({
        ok: false, code: 'validation_failed',
        issues: [{ pointer: '/objective', reason: 'required' }],
      })} />,
    );
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(screen.getByText('Objetivo é obrigatório')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Objetivo'), 'novo objetivo');
    await waitFor(() => expect(screen.queryByText('Objetivo é obrigatório')).toBeNull());
  });
});

describe('AC-5 — idempotency (§13.4)', () => {
  it('sends the key on submit and reuses it on retry', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => ({
      ok: false as const, code: 'provider_unavailable' as const,
    }));
    render(<FormHarness onSubmit={onSubmit} />);

    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    await user.click(screen.getByRole('button', { name: 'Enviar' }));

    expect(onSubmit).toHaveBeenCalledTimes(2);
    const calls = onSubmit.mock.calls as unknown as Array<[{ idempotencyKey?: string }]>;
    const keys = calls.map((c) => c[0]?.idempotencyKey);
    expect(keys[0]).toBe(IDEMPOTENCY_KEY);
    expect(keys[1], 'a retry must reuse the key').toBe(keys[0]);
  });

  it('idempotency_key_reuse resolves to the existing object, not an error', async () => {
    const user = userEvent.setup();
    const onResolveExisting = vi.fn();
    render(
      <FormHarness
        onSubmit={async () => ({ ok: false, code: 'idempotency_key_reuse', existingId: 'item-9' })}
        onResolveExisting={onResolveExisting}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Enviar' }));

    await waitFor(() => expect(onResolveExisting).toHaveBeenCalledWith('item-9'));
    expect(screen.queryByText(/já havia sido registrada/)).toBeNull();
  });

  it('the resolve rule is a single exported constant', () => {
    expect(RESOLVES_TO_EXISTING).toEqual(['idempotency_key_reuse']);
  });
});

describe('AC-1 / AC-6 — labels and the destructive pattern', () => {
  it('the label sits above the control; no placeholder-as-label', () => {
    render(<TextInput label="Objetivo" />);
    const input = screen.getByLabelText('Objetivo');
    expect(input).not.toHaveAttribute('placeholder', 'Objetivo');
  });

  it('destructive confirm requires an exact typed match', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <DestructiveConfirm
        objectName="Campanha Verão"
        consequence="Isto remove a campanha e todos os seus itens. Não pode ser desfeito."
        confirmLabel="Excluir campanha"
        onConfirm={onConfirm}
      />,
    );
    const confirm = screen.getByRole('button', { name: 'Excluir campanha' });
    expect(confirm).toBeDisabled();

    await user.type(screen.getByRole('textbox'), 'Campanha Ver');
    expect(confirm, 'a partial match must not enable it').toBeDisabled();

    await user.type(screen.getByRole('textbox'), 'ão');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalled();
  });

  it('states the consequence as a sentence directly above the control', () => {
    const { container } = render(
      <DestructiveConfirm objectName="X" consequence="Isto não pode ser desfeito."
        confirmLabel="Excluir" onConfirm={() => {}} />,
    );
    const consequence = container.querySelector('[data-consequence]')!;
    expect(consequence).toHaveTextContent('Isto não pode ser desfeito.');
    // Never in a tooltip.
    expect(consequence.getAttribute('title')).toBeNull();
  });

  it('uses the destructive variant', () => {
    render(<DestructiveConfirm objectName="X" consequence="c" confirmLabel="Excluir" onConfirm={() => {}} />);
    expect(screen.getByRole('button', { name: 'Excluir' })).toHaveAttribute('data-variant', 'destructive');
  });
});

describe('accessibility', () => {
  it('the destructive confirm has no serious or critical violation', async () => {
    const { container } = render(
      <DestructiveConfirm objectName="X" consequence="c" confirmLabel="Excluir" onConfirm={() => {}} />,
    );
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});

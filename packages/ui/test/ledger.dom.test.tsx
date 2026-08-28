import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  AdjustmentDialog, AppendOnlyAffordanceError, AppendOnlyNotice, ReservationChain,
  assertNoEditOrDeleteAffordance, runningBalances, type LedgerEntryRow,
} from '../src/index';
import { MfaReassertionProvider } from '../src/overlays/mfa-reassertion';

/** P23.06 — the usage ledger experience (§33.5, ADR-0018, FF-07/FF-11). */

const ENTRIES: LedgerEntryRow[] = [
  { id: 'e-1', cycleId: 'c-1', entryType: 'reserve', seconds: 60, direction: 'debit', reasonCode: 'render_start', createdAt: '2026-01-01T10:00:00Z', createdBy: 'system', generationAttemptId: 'attempt-1', reservationId: 'res-1' },
  { id: 'e-2', cycleId: 'c-1', entryType: 'release', seconds: 60, direction: 'credit', reasonCode: 'reservation_settled', createdAt: '2026-01-01T10:01:00Z', createdBy: 'system', generationAttemptId: 'attempt-1', reservationId: 'res-1' },
  { id: 'e-3', cycleId: 'c-1', entryType: 'commit', seconds: 90, direction: 'debit', reasonCode: 'render_completed', createdAt: '2026-01-01T10:01:00Z', createdBy: 'system', generationAttemptId: 'attempt-1', reservationId: null },
  { id: 'e-4', cycleId: 'c-1', entryType: 'adjustment', seconds: 30, direction: 'credit', reasonCode: 'operator_goodwill', createdAt: '2026-01-01T11:00:00Z', createdBy: 'admin-1', generationAttemptId: null, reservationId: null },
];

describe('AC-1 — running balance is a fold over entries, never a stored counter', () => {
  it('subtracts commits and adjusts by direction on adjustments; reserve/release do not move it', () => {
    const balances = runningBalances(ENTRIES, 1000);
    expect(balances.get('e-1')).toBe(1000); // reserve does not touch the committed balance
    expect(balances.get('e-2')).toBe(1000); // release does not either
    expect(balances.get('e-3')).toBe(910); // commit -90
    expect(balances.get('e-4')).toBe(940); // credit adjustment +30
  });
});

describe('AC-3 — a reservation is never presented as a charge', () => {
  it('the four entry types are visually distinct chips', () => {
    render(<ReservationChain entries={ENTRIES} generationAttemptId="attempt-1" />);
    expect(screen.getByText('Reserva')).toBeInTheDocument();
    expect(screen.getByText('Liberação')).toBeInTheDocument();
    expect(screen.getByText('Consumo confirmado')).toBeInTheDocument();
  });
});

describe('AC-4/EX-P23-17 — the reserve → commit → release chain renders per generation attempt', () => {
  it('groups only the entries sharing the given attempt id, in order', () => {
    render(<ReservationChain entries={ENTRIES} generationAttemptId="attempt-1" />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3); // reserve, release, commit — not the unrelated adjustment
    expect(items[0]).toHaveAttribute('data-entry-type', 'reserve');
    expect(items[2]).toHaveAttribute('data-entry-type', 'commit');
  });
});

describe('AC-5 — a committed entry is marked final, offering no reversal', () => {
  it('the commit row states it is final', () => {
    render(<ReservationChain entries={ENTRIES} generationAttemptId="attempt-1" />);
    expect(screen.getByText(/Final — sem reversão/)).toBeInTheDocument();
  });

  it('a reserve/release row never claims finality', () => {
    render(<ReservationChain entries={[ENTRIES[0]!]} generationAttemptId="attempt-1" />);
    expect(screen.queryByText(/Final/)).not.toBeInTheDocument();
  });
});

describe('AC-2/EX-P23-01 — no edit or delete affordance exists anywhere', () => {
  it('the append-only notice renders', () => {
    render(<AppendOnlyNotice />);
    expect(screen.getByText(/apenas para leitura e acréscimo/)).toBeInTheDocument();
  });

  it('the real ledger surface (append-only notice + chain + adjustment dialog) has no edit/delete affordance', () => {
    const { container } = render(
      <MfaReassertionProvider>
        <AppendOnlyNotice />
        <ReservationChain entries={ENTRIES} generationAttemptId="attempt-1" />
        <AdjustmentDialog open actorLabel="ana@vyra.test" verifyCode={vi.fn().mockResolvedValue(true)} onSubmit={vi.fn()} onClose={() => {}} />
      </MfaReassertionProvider>,
    );
    expect(() => assertNoEditOrDeleteAffordance(container)).not.toThrow();
    // "Record adjustment" itself must not trip the assertion (it is a new entry, not an edit).
    expect(screen.getByRole('button', { name: 'Registrar ajuste' })).toBeInTheDocument();
  });

  it('EX-P23-XX (seeded) — an edit button turns the assertion red, naming the label', () => {
    const { container } = render(
      <div>
        <button type="button">Editar lançamento</button>
      </div>,
    );
    expect(() => assertNoEditOrDeleteAffordance(container)).toThrow(AppendOnlyAffordanceError);
    expect(() => assertNoEditOrDeleteAffordance(container)).toThrow(/Editar lançamento/);
  });

  it('a seeded delete control also turns the assertion red', () => {
    const { container } = render(
      <div>
        <button type="button">Delete entry</button>
      </div>,
    );
    expect(() => assertNoEditOrDeleteAffordance(container)).toThrow(AppendOnlyAffordanceError);
  });
});

describe('AC-6 — adjustments require a reason and MFA re-assertion, and are audited', () => {
  it('the submit button is disabled until seconds and reason are both provided', async () => {
    render(
      <MfaReassertionProvider>
        <AdjustmentDialog open actorLabel="ana@vyra.test" verifyCode={vi.fn().mockResolvedValue(true)} onSubmit={vi.fn()} onClose={() => {}} />
      </MfaReassertionProvider>,
    );
    expect(screen.getByRole('button', { name: 'Registrar ajuste' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Segundos/), '30');
    await userEvent.type(screen.getByLabelText(/Código do motivo/), 'operator_goodwill');
    expect(screen.getByRole('button', { name: 'Registrar ajuste' })).toBeEnabled();
  });

  it('submitting without a prior re-assertion prompts for an MFA code before onSubmit fires', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const verifyCode = vi.fn().mockResolvedValue(true);
    render(
      <MfaReassertionProvider>
        <AdjustmentDialog open actorLabel="ana@vyra.test" verifyCode={verifyCode} onSubmit={onSubmit} onClose={() => {}} />
      </MfaReassertionProvider>,
    );
    await userEvent.type(screen.getByLabelText(/Segundos/), '30');
    await userEvent.type(screen.getByLabelText(/Código do motivo/), 'operator_goodwill');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar ajuste' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Código MFA')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Código MFA'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(onSubmit).toHaveBeenCalledWith({ seconds: 30, direction: 'credit', reasonCode: 'operator_goodwill' });
  });
});

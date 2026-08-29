'use client';

import { useState } from 'react';
import { Button, TextInput, RadioGroup } from '../primitives/controls';
import { StatusChip } from '../status/status-chip';
import { translate } from '../i18n/strings';
import { MfaCodePrompt, useMfaReassertion, type MfaVerify } from '../overlays/mfa-reassertion';

/**
 * `control-usage` — P23.06 (§33.5, FR-C04, ADR-0018, FF-07/FF-11).
 *
 * There is no `Edit`/`Delete` affordance anywhere in this file — only
 * `AdjustmentDialog`, which creates a **new** entry (`packages/ui/src/
 * control/append-only-assertion.ts` is what proves that, not merely this
 * comment).
 */

export interface LedgerEntryRow {
  readonly id: string;
  readonly cycleId: string;
  readonly entryType: 'reserve' | 'commit' | 'release' | 'adjustment';
  readonly seconds: number;
  readonly direction: 'debit' | 'credit';
  readonly reasonCode: string;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly generationAttemptId: string | null;
  readonly reservationId: string | null;
}

/** AC-1 — the running balance column: a fold over entries, oldest first, never a stored counter (FF-07's own principle, applied to the display). */
export function runningBalances(entries: readonly LedgerEntryRow[], entitlementSeconds: number): ReadonlyMap<string, number> {
  const chronological = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const balances = new Map<string, number>();
  let running = entitlementSeconds;
  for (const entry of chronological) {
    if (entry.entryType === 'commit') running -= entry.seconds;
    else if (entry.entryType === 'adjustment') running += entry.direction === 'credit' ? entry.seconds : -entry.seconds;
    // reserve/release do not change the committed balance (usage-ledger.md §7's reservation table owns "held").
    balances.set(entry.id, running);
  }
  return balances;
}

export function LedgerEntryTypeChip({ entryType }: { entryType: LedgerEntryRow['entryType'] }) {
  return <StatusChip vocabulary="ledgerEntryType" state={entryType} />;
}

/** AC-5 — a commit is marked final; no reversal is ever offered (T11 has no compensation). */
export function CommitFinalityNote({ entryType }: { entryType: LedgerEntryRow['entryType'] }) {
  if (entryType !== 'commit') return null;
  return <span className="vyra-type-label-sm" data-final="true">{translate('controlUsage.commitFinal')}</span>;
}

/** §33.5 — the reserve → commit → release chain for one generation attempt (AC-4, EX-P23-17). */
export function ReservationChain({ entries, generationAttemptId }: { entries: readonly LedgerEntryRow[]; generationAttemptId: string }) {
  const chain = entries
    .filter((e) => e.generationAttemptId === generationAttemptId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (chain.length === 0) {
    return <p className="vyra-type-body-sm">{translate('controlUsage.chainEmpty')}</p>;
  }

  return (
    <ol className="vyra-reservation-chain" aria-label={translate('controlUsage.chainLabel')}>
      {chain.map((entry) => (
        <li key={entry.id} data-entry-type={entry.entryType}>
          <LedgerEntryTypeChip entryType={entry.entryType} />
          <span className="vyra-type-body-sm">{entry.seconds}s · {entry.reasonCode}</span>
          <CommitFinalityNote entryType={entry.entryType} />
        </li>
      ))}
    </ol>
  );
}

export function AppendOnlyNotice() {
  return <p className="vyra-type-body-sm" data-append-only-notice="true">{translate('controlUsage.appendOnlyNotice')}</p>;
}

export interface AdjustmentDialogProps {
  open: boolean;
  onClose: () => void;
  actorLabel: string;
  verifyCode: MfaVerify;
  onSubmit: (input: { seconds: number; direction: 'credit' | 'debit'; reasonCode: string }) => Promise<void>;
}

/**
 * AC-2/AC-6 — the *only* correction path: creates a new `adjustment` entry,
 * requires a reason and MFA re-assertion, and is audited. Never labelled
 * "edit" or "correct" — always "Registrar ajuste"/"Record adjustment".
 */
export function AdjustmentDialog({ open, onClose, actorLabel, verifyCode, onSubmit }: AdjustmentDialogProps) {
  const [seconds, setSeconds] = useState('');
  const [direction, setDirection] = useState<'credit' | 'debit'>('credit');
  const [reasonCode, setReasonCode] = useState('');
  const [mfaOpen, setMfaOpen] = useState(false);
  const { withinWindow, assert } = useMfaReassertion();

  if (!open) return null;

  const canSubmit = seconds.trim() !== '' && Number(seconds) > 0 && reasonCode.trim() !== '';

  const doSubmit = async () => {
    await onSubmit({ seconds: Number(seconds), direction, reasonCode });
    setSeconds('');
    setReasonCode('');
    onClose();
  };

  const requestSubmit = async () => {
    if (!canSubmit) return;
    if (withinWindow) {
      await doSubmit();
      return;
    }
    setMfaOpen(true);
  };

  return (
    <div className="vyra-adjustment-dialog" data-open="true">
      <p className="vyra-type-body-sm" data-audit-notice="true">
        {translate('controlUsage.adjustmentNotice', undefined, { actor: actorLabel })}
      </p>
      <TextInput label={translate('controlUsage.secondsLabel')} type="number" value={seconds} onChange={(e) => setSeconds(e.target.value)} required />
      <RadioGroup
        legend={translate('controlUsage.directionLabel')}
        name="adjustment-direction"
        value={direction}
        onChange={(v) => setDirection(v as 'credit' | 'debit')}
        options={[
          { value: 'credit', label: translate('controlUsage.directionCredit') },
          { value: 'debit', label: translate('controlUsage.directionDebit') },
        ]}
      />
      <TextInput label={translate('controlUsage.reasonLabel')} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} required />
      <Button type="button" onClick={requestSubmit} disabled={!canSubmit}>
        {translate('controlUsage.submit')}
      </Button>
      <MfaCodePrompt
        open={mfaOpen}
        onClose={() => setMfaOpen(false)}
        verifyCode={verifyCode}
        onVerified={async () => {
          assert();
          await doSubmit();
        }}
      />
    </div>
  );
}

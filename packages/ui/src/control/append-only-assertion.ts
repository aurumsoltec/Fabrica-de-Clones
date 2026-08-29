/**
 * The append-only affordance assertion — P23.06/P23.07/P23.09 (FF-11, AE2).
 *
 * `usage_ledger_entry` and `audit_record` are append-only by database grant
 * (FF-11's `has_table_privilege(...UPDATE/DELETE)` check); this is that same
 * guarantee's UI-side mirror: no ledger or audit surface may render an edit
 * or delete affordance, because that would teach an operator to expect a
 * mutation the architecture forbids. Reusable across every ledger/audit
 * screen (P23.06, P23.07, P23.09) and by `P24.07`'s Control blueprint sweep.
 */

const FORBIDDEN_LABEL_PATTERNS = [
  /\bedit\b/i, /\beditar\b/i, /\bedição\b/i,
  /\bdelete\b/i, /\bexcluir\b/i, /\bapagar\b/i, /\bremover\b/i, /\bremove\b/i,
  /\bcorrigir\b/i, /\bcorrect\b/i, /\bcorrection\b/i, /\bcorreção\b/i,
];

export class AppendOnlyAffordanceError extends Error {
  constructor(label: string) {
    super(
      `FF-11/AE2: "${label}" looks like an edit/delete/correction affordance on an ` +
        'append-only ledger or audit surface. A correction is a new entry — an adjustment — never a mutation of history.',
    );
    this.name = 'AppendOnlyAffordanceError';
  }
}

/**
 * Scans every interactive control (`button`, `[role=button]`, `a`) in
 * `container` and throws, naming the label, the moment one looks like an
 * edit/delete/correction affordance. "Record adjustment" / "Ajuste" is
 * explicitly exempted — the one sanctioned way to correct a ledger, and
 * itself a new entry, never a mutation (§33.5).
 */
export function assertNoEditOrDeleteAffordance(container: ParentNode): void {
  const controls = container.querySelectorAll('button, [role="button"], a');
  for (const control of Array.from(controls)) {
    const label = (control.textContent ?? '').trim();
    if (!label) continue;
    if (/ajuste|adjustment/i.test(label)) continue;
    for (const pattern of FORBIDDEN_LABEL_PATTERNS) {
      if (pattern.test(label)) throw new AppendOnlyAffordanceError(label);
    }
  }
}

import { StatusIcon } from '../icons/semantic';
import { STATUS_VOCABULARIES, type StatusEntry } from './status-table';

/**
 * StatusChip — §21 (P18.13).
 *
 * Renders label, tone and indicator from the one table. There is no `label`
 * prop: the words come from the table keyed by state, so a caller cannot spell
 * a state string of its own.
 */
export type Vocabulary = keyof typeof STATUS_VOCABULARIES;

export interface StatusChipProps {
  vocabulary: Vocabulary;
  state: string;
}

export class UnknownStatusError extends Error {
  constructor(vocabulary: string, state: string) {
    super(
      `§21: "${state}" is not in the ${vocabulary} vocabulary. ` +
        `A state added to the state machine needs a table entry before it can render.`,
    );
    this.name = 'UnknownStatusError';
  }
}

export function resolveStatus(vocabulary: Vocabulary, state: string): StatusEntry {
  const found = STATUS_VOCABULARIES[vocabulary][state];
  if (!found) throw new UnknownStatusError(vocabulary, state);
  return found;
}

export function StatusChip({ vocabulary, state }: StatusChipProps) {
  const entry = resolveStatus(vocabulary, state);

  return (
    <span
      className={`vyra-status-chip vyra-tone-${entry.tone}`}
      data-state={entry.state}
      data-tone={entry.tone}
      data-indicator={entry.indicator}
    >
      <StatusIcon kind={entry.iconKind} label={entry.label} size={14} />
      {/* §5.2 — the label always accompanies the indicator. */}
      <span className="vyra-status-label vyra-type-label-md">{entry.label}</span>
    </span>
  );
}

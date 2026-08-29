/**
 * P22.03 AC-2/AC-3 — a word-level diff between two script versions. A
 * classic LCS-based diff (`O(n*m)` on word count, not character count — a
 * script body is small enough that this is never the bottleneck a
 * character-level Myers diff would need to justify).
 */

export type WordDiffKind = 'equal' | 'insert' | 'delete';

export interface WordDiffToken {
  readonly kind: WordDiffKind;
  readonly text: string;
}

function tokenize(text: string): string[] {
  return text.split(/(\s+)/).filter((t) => t.length > 0);
}

/** The diff, expressed as the sequence of tokens the *new* (`toText`) side renders, each carrying whether it is unchanged or inserted, plus the tokens the *old* side renders for deletions. Returned as one interleaved list so a caller can render either side by filtering out the kind it does not show. */
export function wordDiff(fromText: string, toText: string): WordDiffToken[] {
  const a = tokenize(fromText);
  const b = tokenize(toText);
  const n = a.length;
  const m = b.length;
  // Standard LCS table.
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const tokens: WordDiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      tokens.push({ kind: 'equal', text: a[i]! });
      i++; j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      tokens.push({ kind: 'delete', text: a[i]! });
      i++;
    } else {
      tokens.push({ kind: 'insert', text: b[j]! });
      j++;
    }
  }
  while (i < n) { tokens.push({ kind: 'delete', text: a[i]! }); i++; }
  while (j < m) { tokens.push({ kind: 'insert', text: b[j]! }); j++; }
  return tokens;
}

/** AC-3 — the diff is navigable change-by-change: contiguous runs of the same non-`equal` kind collapse into one "change" for `n`/`p` navigation and screen-reader announcement. */
export interface WordDiffChange {
  readonly kind: 'insert' | 'delete';
  readonly text: string;
  readonly tokenStart: number;
  readonly tokenEnd: number;
}

export function diffChanges(tokens: readonly WordDiffToken[]): WordDiffChange[] {
  const changes: WordDiffChange[] = [];
  let i = 0;
  while (i < tokens.length) {
    const kind = tokens[i]!.kind;
    if (kind === 'equal') { i++; continue; }
    let j = i;
    let text = '';
    while (j < tokens.length && tokens[j]!.kind === kind) { text += tokens[j]!.text; j++; }
    changes.push({ kind, text, tokenStart: i, tokenEnd: j });
    i = j;
  }
  return changes;
}

/**
 * P21.09 — configuration `workflows-state-machines.md` documents but no API
 * response exposes. T07's own guard column states it plainly: "revisions <
 * `maxScriptRevisions`" with the value "3×" — read directly from that table,
 * not guessed. No equivalent cap is documented for T16 (video rejection),
 * so the "last revision" warning (AC-5) applies to script approval only.
 */
export const MAX_SCRIPT_REVISIONS = 3;

export const REVISION_TAGS = ['tone', 'accuracy', 'length', 'compliance'] as const;
export type RevisionTag = (typeof REVISION_TAGS)[number];

/** `rejectRequestSchema` (`packages/contracts`) has one field: `reason`. Structured tags are a Portal-only UX convenience folded into that single string, never a second field the API does not accept. */
export function composeRevisionReason(tags: readonly RevisionTag[], reason: string): string {
  if (tags.length === 0) return reason;
  return `[${tags.join(', ')}] ${reason}`;
}

export const REVISION_REASON_MIN_LENGTH = 10;

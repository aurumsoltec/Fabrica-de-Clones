import type { KnowledgeFailureReason } from '@vyra/contracts';

/**
 * Plain-text parsing (P9.02) — the `text`, `faq`, `methodology`, `offer` and
 * `institutional_knowledge` kinds, and the fallback used for a `link` fetch
 * whose response is not HTML.
 */

export class TextParseError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'TextParseError';
  }
}

/** AC-1 — normalises to text. AC-3 — invalid encoding is a named failure, not mojibake stored silently. */
export function parsePlainText(bytes: Buffer): { text: string } {
  const text = bytes.toString('utf8');
  // A round-trip check: re-encoding invalid UTF-8 replaces the offending
  // bytes with U+FFFD, which is how Node signals a decoding failure without
  // throwing. A significant fraction of replacement characters means the
  // source was not actually UTF-8 text.
  const replacementRatio = (text.match(/�/g)?.length ?? 0) / Math.max(1, text.length);
  if (replacementRatio > 0.01) {
    throw new TextParseError('malformed_input', 'content is not valid UTF-8 text');
  }
  if (text.trim().length === 0) {
    throw new TextParseError('malformed_input', 'text content is empty');
  }
  return { text };
}

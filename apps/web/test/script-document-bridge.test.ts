/**
 * P22.02 — the plain-text <-> VYRA-document bridge. The one invariant that
 * actually matters: `toVyraDocument` must never produce a `hook` over
 * `HOOK_MAX_CHARS`, or the P19.07 editor's own char-limit transaction filter
 * would make the script permanently uneditable (any further keystroke gets
 * silently rejected once the existing hook is already over budget).
 */
import { describe, expect, it } from 'vitest';
import { HOOK_MAX_CHARS } from '@vyra/ui/editor';
import { toPlainText, toVyraDocument } from '../src/lib/script-document-bridge';

describe('toVyraDocument', () => {
  it('never produces a hook over HOOK_MAX_CHARS, even for a long single-sentence script', () => {
    const longBody = 'a'.repeat(1000);
    const doc = toVyraDocument(longBody);
    const hook = doc.content[0]!;
    expect(hook.type).toBe('hook');
    expect((hook.content?.[0]?.text ?? '').length).toBeLessThanOrEqual(HOOK_MAX_CHARS);
  });

  it('splits a short two-sentence script into a hook and a section', () => {
    const doc = toVyraDocument('Hello world. This is the rest.');
    expect(doc.content[0]).toMatchObject({ type: 'hook' });
    expect(doc.content[1]).toMatchObject({ type: 'section' });
  });

  it('produces hook-only for text with no sentence boundary under the char limit', () => {
    const doc = toVyraDocument('short');
    expect(doc.content).toHaveLength(1);
    expect(doc.content[0]).toMatchObject({ type: 'hook' });
  });

  it('handles empty input without throwing', () => {
    expect(() => toVyraDocument('')).not.toThrow();
  });
});

describe('toPlainText', () => {
  it('round-trips a simple document back to its concatenated text', () => {
    const doc = toVyraDocument('Hello world. This is the rest.');
    const text = toPlainText(doc);
    expect(text).toContain('Hello world.');
    expect(text).toContain('This is the rest.');
  });
});

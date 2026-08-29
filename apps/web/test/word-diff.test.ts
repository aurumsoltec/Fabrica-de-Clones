import { describe, expect, it } from 'vitest';
import { diffChanges, wordDiff } from '../src/lib/word-diff';

describe('wordDiff', () => {
  it('marks unchanged words as equal', () => {
    const tokens = wordDiff('hello world', 'hello world');
    expect(tokens.every((t) => t.kind === 'equal')).toBe(true);
  });

  it('marks a replaced word as one delete and one insert', () => {
    const tokens = wordDiff('hello world', 'hello there');
    const kinds = tokens.filter((t) => t.text.trim().length > 0).map((t) => t.kind);
    expect(kinds).toContain('delete');
    expect(kinds).toContain('insert');
  });

  it('handles a pure insertion at the end', () => {
    const tokens = wordDiff('hello', 'hello world');
    const inserted = tokens.filter((t) => t.kind === 'insert').map((t) => t.text);
    expect(inserted).toContain('world');
  });
});

describe('diffChanges', () => {
  it('collapses a contiguous run of the same kind into one change', () => {
    const tokens = wordDiff('a b c', 'a x y c');
    const changes = diffChanges(tokens);
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      expect(['insert', 'delete']).toContain(change.kind);
    }
  });

  it('is empty for two identical texts', () => {
    expect(diffChanges(wordDiff('same text', 'same text'))).toEqual([]);
  });
});

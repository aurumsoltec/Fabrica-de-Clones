import { describe, it, expect } from 'vitest';
import { chunkText } from './chunk';

describe('chunkText — P9.03 AC-1, AC-4', () => {
  it('splits text into overlapping chunks of the configured size', () => {
    const words = Array.from({ length: 25 }, (_, i) => `w${i}`).join(' ');
    const chunks = chunkText(words, { chunkSizeTokens: 10, overlapTokens: 2 });

    expect(chunks[0]!.ordinal).toBe(0);
    expect(chunks[0]!.tokenCount).toBe(10);
    expect(chunks[0]!.text.split(' ')).toEqual(Array.from({ length: 10 }, (_, i) => `w${i}`));

    // Overlap: chunk 1 starts 2 words before chunk 0 ended.
    expect(chunks[1]!.text.split(' ')[0]).toBe('w8');
  });

  it('produces ordinals starting at zero, strictly increasing', () => {
    const words = Array.from({ length: 50 }, (_, i) => `w${i}`).join(' ');
    const chunks = chunkText(words, { chunkSizeTokens: 10, overlapTokens: 0 });
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i));
  });

  it('returns a single chunk when the text is shorter than the chunk size', () => {
    const chunks = chunkText('short text here', { chunkSizeTokens: 400, overlapTokens: 40 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toBe('short text here');
  });

  it('returns no chunks for empty text', () => {
    expect(chunkText('   ', { chunkSizeTokens: 10, overlapTokens: 2 })).toEqual([]);
  });

  it('never produces a trailing duplicate chunk when the text ends exactly on a boundary', () => {
    const words = Array.from({ length: 20 }, (_, i) => `w${i}`).join(' ');
    const chunks = chunkText(words, { chunkSizeTokens: 10, overlapTokens: 0 });
    expect(chunks).toHaveLength(2);
  });

  it('rejects an overlap configured >= the chunk size', () => {
    expect(() => chunkText('a b c', { chunkSizeTokens: 5, overlapTokens: 5 })).toThrow();
  });
});

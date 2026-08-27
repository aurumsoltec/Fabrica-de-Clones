/**
 * Chunking (P9.03) — `knowledge-engine.md` §3.
 *
 * Pure text splitting: no I/O, no tenant, no embedding. `token_count` is a
 * word-count approximation (no tokenizer dependency exists anywhere in this
 * codebase); it is consistent and deterministic, which is what chunk-size
 * configuration and the `knowledge_chunk.token_count` column need — it is not
 * a claim of exact LLM-tokenizer parity.
 */

export interface ChunkParams {
  /** From configuration (FF-13), never a literal at the call site. */
  chunkSizeTokens: number;
  overlapTokens: number;
}

export interface TextChunk {
  ordinal: number;
  text: string;
  tokenCount: number;
}

/** P9.03 AC-4 — chunk parameters come from configuration, asserted by the caller passing them in. */
export function chunkText(text: string, params: ChunkParams): TextChunk[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return [];

  const { chunkSizeTokens, overlapTokens } = params;
  if (chunkSizeTokens <= 0) throw new Error('chunkSizeTokens must be positive');
  if (overlapTokens >= chunkSizeTokens) throw new Error('overlapTokens must be smaller than chunkSizeTokens');

  const stride = chunkSizeTokens - overlapTokens;
  const chunks: TextChunk[] = [];
  let ordinal = 0;

  for (let start = 0; start < words.length; start += stride) {
    const slice = words.slice(start, start + chunkSizeTokens);
    chunks.push({ ordinal, text: slice.join(' '), tokenCount: slice.length });
    ordinal += 1;
    if (start + chunkSizeTokens >= words.length) break;
  }

  return chunks;
}

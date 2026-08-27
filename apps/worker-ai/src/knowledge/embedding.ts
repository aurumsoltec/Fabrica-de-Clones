import type { IntelligenceProvider } from '@vyra/providers';
import { isProviderError } from '@vyra/providers';
import type { KnowledgeFailureReason } from '@vyra/contracts';

/**
 * Embedding generation (P9.04) — `knowledge-engine.md` §1.
 *
 * AC-1 — the only call to a provider is through `IntelligenceProvider.embed`
 * (the P4.01 port); nothing here imports a vendor SDK (FF-02).
 * AC-2 — the model identifier lives in configuration (FF-09) and is passed
 * in as `role`, never a literal here.
 * AC-3 — a provider failure is reclassified rather than swallowed: retryable
 * failures (per the P4.02 taxonomy) are surfaced as such so the caller's
 * queue-retry policy (P7.03) governs the redelivery, non-retryable failures
 * become a knowledge-specific, stable reason.
 */

export class EmbeddingFailedError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    public readonly retryable: boolean,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'EmbeddingFailedError';
  }
}

export interface EmbedChunksInput {
  provider: IntelligenceProvider;
  /** FF-09 — configuration, e.g. `KNOWLEDGE_EMBEDDING_MODEL`. */
  model: string;
  texts: readonly string[];
  /** FF-13 — configuration. Every produced vector must have exactly this many dimensions. */
  expectedDimensions: number;
}

export async function embedChunks(input: EmbedChunksInput): Promise<number[][]> {
  let vectors: number[][];
  try {
    vectors = await input.provider.embed({ role: input.model, inputs: [...input.texts] });
  } catch (error) {
    if (isProviderError(error)) {
      throw new EmbeddingFailedError(
        'embedding_provider_unavailable',
        error.retryable,
        `embedding provider failed: ${error.message}`,
        { cause: error },
      );
    }
    throw error;
  }

  for (const vector of vectors) {
    if (vector.length !== input.expectedDimensions) {
      // AC-4 — a width mismatch is detected here, before a single row is
      // written; `knowledge_chunk.embedding`'s fixed column width is the
      // second, DB-enforced backstop for the same invariant.
      throw new EmbeddingFailedError(
        'embedding_dimension_mismatch',
        false,
        `embedding provider returned a ${vector.length}-dimension vector; configuration expects ${input.expectedDimensions}`,
      );
    }
  }

  return vectors;
}

import { z } from 'zod';

/**
 * `GET /studio/retrieval-traces/{id}` — ADR-0036 (P15.12 dependency
 * closure). Which chunks and scores fed a generation, resolved to their
 * text (`knowledge-engine.md` §4). `CONTENT_STRATEGIST`-only, same role as
 * `GET /studio/knowledge-sources` (`api-contracts.md` §4).
 */
export const retrievedChunkViewSchema = z.object({
  chunkId: z.string().uuid(),
  /** `null` when the chunk was deleted (source removed) after the trace was recorded — never fabricated text. */
  text: z.string().nullable(),
  ordinal: z.number().int().nullable(),
  sourceId: z.string().uuid().nullable(),
  score: z.number(),
});
export type RetrievedChunkView = z.infer<typeof retrievedChunkViewSchema>;

export const retrievalTraceDetailSchema = z.object({
  id: z.string().uuid(),
  contentItemId: z.string().uuid().nullable(),
  query: z.string(),
  chunks: z.array(retrievedChunkViewSchema),
  retrievedAt: z.string().datetime({ offset: true }),
});
export type RetrievalTraceDetailView = z.infer<typeof retrievalTraceDetailSchema>;

export const studioRetrievalTraceQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioRetrievalTraceQuery = z.infer<typeof studioRetrievalTraceQuerySchema>;

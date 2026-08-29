import { z } from 'zod';
import {
  knowledgeFailureReasonSchema,
  knowledgeSourceKindSchema,
  knowledgeSourceOriginSchema,
  knowledgeSourceStatusSchema,
} from './primitives';

/**
 * `api-contracts.md` §3.6 / §4 (`GET/POST /knowledge-sources*`,
 * `GET /studio/knowledge-sources`) — request/response shapes. The
 * enums (`primitives.ts`) predate this file; nothing consumed them into an
 * HTTP-facing shape until now.
 */

export const uploadUrlRequestSchema = z
  .object({
    contentType: z.string().min(1),
    /** ADR-0016 — presigned uploads carry an enforced content length. */
    maxByteLength: z.number().int().positive(),
  })
  .strict();
export type UploadUrlRequest = z.infer<typeof uploadUrlRequestSchema>;

export const uploadUrlResponseSchema = z.object({
  url: z.string().min(1),
  expiresAt: z.string().datetime({ offset: true }),
  requiredHeaders: z.record(z.string()),
  /** Opaque; the client echoes this back verbatim in the register call's `sourceRef`. */
  sourceRef: z.string().min(1),
});
export type UploadUrlResponse = z.infer<typeof uploadUrlResponseSchema>;

export const registerKnowledgeSourceRequestSchema = z
  .object({
    kind: knowledgeSourceKindSchema,
    origin: knowledgeSourceOriginSchema,
    declaredContentType: z.string().min(1),
    declaredByteSize: z.number().int().positive(),
    /** The `sourceRef` an upload-url call returned, or a tenant-supplied link (origin: 'link'). */
    sourceRef: z.string().min(1),
  })
  .strict();
export type RegisterKnowledgeSourceRequest = z.infer<typeof registerKnowledgeSourceRequestSchema>;

export const knowledgeSourceViewSchema = z.object({
  id: z.string().uuid(),
  kind: knowledgeSourceKindSchema,
  origin: knowledgeSourceOriginSchema,
  status: knowledgeSourceStatusSchema,
  version: z.number().int(),
  declaredContentType: z.string(),
  declaredByteSize: z.number().int(),
  failureReason: knowledgeFailureReasonSchema.nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type KnowledgeSourceView = z.infer<typeof knowledgeSourceViewSchema>;

export const listKnowledgeSourcesQuerySchema = z.object({
  status: knowledgeSourceStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(100),
});
export type ListKnowledgeSourcesQuery = z.infer<typeof listKnowledgeSourcesQuerySchema>;

/** Studio (`GET /studio/knowledge-sources?tenantId=`) — internal routes take an explicit tenantId (api-contracts.md §4). */
export const studioListKnowledgeSourcesQuerySchema = listKnowledgeSourcesQuerySchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioListKnowledgeSourcesQuery = z.infer<typeof studioListKnowledgeSourcesQuerySchema>;

/** `POST /studio/knowledge-sources/upload-url` — ADR-0037 (P22.04 AC-3). Same presigned-target shape as the Portal route, explicit `tenantId`. */
export const studioUploadUrlRequestSchema = uploadUrlRequestSchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioUploadUrlRequest = z.infer<typeof studioUploadUrlRequestSchema>;

/** `POST /studio/knowledge-sources` — ADR-0037 (P22.04 AC-3). Same registration shape as the Portal route, explicit `tenantId`. */
export const studioRegisterKnowledgeSourceRequestSchema = registerKnowledgeSourceRequestSchema.extend({
  tenantId: z.string().uuid(),
});
export type StudioRegisterKnowledgeSourceRequest = z.infer<typeof studioRegisterKnowledgeSourceRequestSchema>;

/** `GET /studio/knowledge-sources/{id}/chunks?tenantId=` — ADR-0037 (P22.04 AC-4). */
export const studioSourceChunksQuerySchema = z.object({
  tenantId: z.string().uuid(),
});
export type StudioSourceChunksQuery = z.infer<typeof studioSourceChunksQuerySchema>;

export const studioSourceChunkViewSchema = z.object({
  id: z.string().uuid(),
  ordinal: z.number().int(),
  text: z.string(),
});
export type StudioSourceChunkView = z.infer<typeof studioSourceChunkViewSchema>;

/** ADR-0037 (P22.04 AC-4) — one entry in the source's processing history, oldest first. */
export const studioSourceHistoryEntrySchema = z.object({
  status: knowledgeSourceStatusSchema,
  failureReason: knowledgeFailureReasonSchema.nullable(),
  recordedAt: z.string().datetime({ offset: true }),
});
export type StudioSourceHistoryEntry = z.infer<typeof studioSourceHistoryEntrySchema>;

export const studioSourceChunksResponseSchema = z.object({
  data: z.array(studioSourceChunkViewSchema),
  /** The source's total chunk count — the preview above may be capped short of it (P22.04 AC-4's "coverage summary"). */
  totalChunks: z.number().int().nonnegative(),
  /** AC-4's "processing history" — the append-only status log alongside the chunk preview. */
  processingHistory: z.array(studioSourceHistoryEntrySchema),
});
export type StudioSourceChunksResponse = z.infer<typeof studioSourceChunksResponseSchema>;

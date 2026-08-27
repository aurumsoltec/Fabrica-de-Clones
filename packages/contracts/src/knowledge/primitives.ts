import { z } from 'zod';

/**
 * Knowledge engine primitives — `knowledge-engine.md` §1, §2 (P9.01).
 *
 * Fixed, closed sets. `ASM-P9-01`: extending accepted kinds means revisiting
 * the upload validation rules (P9.07), not loosening this list.
 */

/** `knowledge-engine.md` §2, verbatim: the accepted input types. */
export const KNOWLEDGE_SOURCE_KINDS = [
  'document',
  'pdf',
  'presentation',
  'faq',
  'methodology',
  'offer',
  'link',
  'text',
  'audio',
  'prior_content',
  'institutional_knowledge',
] as const;
export type KnowledgeSourceKind = (typeof KNOWLEDGE_SOURCE_KINDS)[number];
export const knowledgeSourceKindSchema = z.enum(KNOWLEDGE_SOURCE_KINDS);

/** `knowledge-engine.md` §1 — the pipeline's status values, verbatim. */
export const KNOWLEDGE_SOURCE_STATUSES = [
  'received',
  'parsing',
  'chunking',
  'embedding',
  'ready',
  'failed',
  'superseded',
] as const;
export type KnowledgeSourceStatus = (typeof KNOWLEDGE_SOURCE_STATUSES)[number];
export const knowledgeSourceStatusSchema = z.enum(KNOWLEDGE_SOURCE_STATUSES);

/**
 * How the bytes reach VYRA. Not named in `knowledge-engine.md` directly, but
 * required to route ingestion: `upload` reads from private S3 (ADR-0016);
 * `link` reads through the egress-controlled fetch (P9.06, `security-architecture.md` §8).
 */
export const KNOWLEDGE_SOURCE_ORIGINS = ['upload', 'link'] as const;
export type KnowledgeSourceOrigin = (typeof KNOWLEDGE_SOURCE_ORIGINS)[number];
export const knowledgeSourceOriginSchema = z.enum(KNOWLEDGE_SOURCE_ORIGINS);

/**
 * Stable, machine-readable failure reasons (FR-KN04, P9.02 AC-3, P9.06 AC-4,
 * P9.07 AC-4). A generic "failed" with no reason is never acceptable.
 */
export const KNOWLEDGE_FAILURE_REASONS = [
  'unsupported_kind',
  'oversized_upload',
  'mime_mismatch',
  'decompression_bomb',
  'malformed_input',
  'pdf_no_text_layer',
  'transcription_unavailable',
  'egress_denied_scheme',
  'egress_denied_network',
  'egress_denied_redirect',
  'egress_fetch_timeout',
  'egress_response_too_large',
  'embedding_dimension_mismatch',
  'embedding_provider_unavailable',
  'tenant_source_limit_exceeded',
  'tenant_storage_limit_exceeded',
] as const;
export type KnowledgeFailureReason = (typeof KNOWLEDGE_FAILURE_REASONS)[number];
export const knowledgeFailureReasonSchema = z.enum(KNOWLEDGE_FAILURE_REASONS);

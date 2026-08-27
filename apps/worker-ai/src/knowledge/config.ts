import type { WorkerConfig } from '@vyra/config';
import { buildEgressGuardConfig, type EgressGuardConfig } from './security/egress-guard';
import type { UploadValidationConfig } from './security/upload-validation';

/**
 * Typed knowledge-engine configuration, derived once from `WorkerConfig`
 * (FF-13 — every limit the pipeline uses comes from configuration).
 */
export interface KnowledgeConfig {
  maxUploadBytes: number;
  maxSourcesPerTenant: number;
  maxTotalBytesPerTenant: number;
  chunkSizeTokens: number;
  chunkOverlapTokens: number;
  embeddingModel: string;
  embeddingDimensions: number;
  retrievalDefaultLimit: number;
  egress: EgressGuardConfig;
  upload: UploadValidationConfig;
}

export function buildKnowledgeConfig(config: WorkerConfig): KnowledgeConfig {
  return {
    maxUploadBytes: config.KNOWLEDGE_MAX_UPLOAD_BYTES,
    maxSourcesPerTenant: config.KNOWLEDGE_MAX_SOURCES_PER_TENANT,
    maxTotalBytesPerTenant: config.KNOWLEDGE_MAX_TOTAL_BYTES_PER_TENANT,
    chunkSizeTokens: config.KNOWLEDGE_CHUNK_SIZE_TOKENS,
    chunkOverlapTokens: config.KNOWLEDGE_CHUNK_OVERLAP_TOKENS,
    embeddingModel: config.KNOWLEDGE_EMBEDDING_MODEL,
    embeddingDimensions: config.KNOWLEDGE_EMBEDDING_DIMENSIONS,
    retrievalDefaultLimit: config.KNOWLEDGE_RETRIEVAL_DEFAULT_LIMIT,
    egress: buildEgressGuardConfig({
      allowedSchemes: config.KNOWLEDGE_EGRESS_ALLOWED_SCHEMES,
      allowedPorts: config.KNOWLEDGE_EGRESS_ALLOWED_PORTS,
      maxRedirects: config.KNOWLEDGE_EGRESS_MAX_REDIRECTS,
      fetchTimeoutMs: config.KNOWLEDGE_EGRESS_FETCH_TIMEOUT_MS,
      maxResponseBytes: config.KNOWLEDGE_MAX_UPLOAD_BYTES,
    }),
    upload: {
      maxUploadBytes: config.KNOWLEDGE_MAX_UPLOAD_BYTES,
      archiveMaxRatio: config.KNOWLEDGE_ARCHIVE_MAX_RATIO,
      archiveMaxUncompressedBytes: config.KNOWLEDGE_ARCHIVE_MAX_UNCOMPRESSED_BYTES,
    },
  };
}

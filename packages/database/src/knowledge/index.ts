export {
  countActiveSources,
  deleteSource,
  findActiveSourceByHash,
  findSourceById,
  listSourcesByTenant,
  listStatusHistory,
  recordContentHash,
  registerAndEnqueueSource,
  registerSource,
  reprocessSource,
  SourceNotFoundError,
  sumActiveDeclaredBytes,
  supersedeSource,
  updateSourceStatus,
  type KnowledgeSourceRecord,
  type ListSourcesOptions,
  type RecordContentHashInput,
  type RegisterSourceInput,
  type ReprocessSourceInput,
  type UpdateSourceStatusInput,
  type SourceStatusHistoryEntry,
} from './knowledge-source';

export {
  EmbeddingDimensionMismatchError,
  countChunksForSource,
  findChunksByIds,
  insertChunks,
  listChunksForSource,
  reassignChunks,
  type ChunkRecord,
  type ChunkToInsert,
} from './knowledge-chunk';

export {
  retrieveChunks,
  type RetrievedChunk,
  type RetrieveChunksInput,
} from './retrieval';

export {
  findRetrievalTraceById,
  linkRetrievalTraceToContentItem,
  recordRetrievalTrace,
  type RecordRetrievalTraceInput,
  type RetrievalTraceRecord,
} from './retrieval-trace';

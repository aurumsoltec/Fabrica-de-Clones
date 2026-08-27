export {
  countActiveSources,
  deleteSource,
  findActiveSourceByHash,
  findSourceById,
  listSourcesByTenant,
  recordContentHash,
  registerAndEnqueueSource,
  registerSource,
  sumActiveDeclaredBytes,
  supersedeSource,
  updateSourceStatus,
  type KnowledgeSourceRecord,
  type ListSourcesOptions,
  type RecordContentHashInput,
  type RegisterSourceInput,
  type UpdateSourceStatusInput,
} from './knowledge-source';

export {
  EmbeddingDimensionMismatchError,
  countChunksForSource,
  insertChunks,
  reassignChunks,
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

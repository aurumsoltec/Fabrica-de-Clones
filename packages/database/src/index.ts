/**
 * @vyra/database — Drizzle schema, migrations, RLS helpers and repository
 * primitives (architecture.md §2.2).
 *
 * The package depends only on `packages/contracts`, enforced by FF-04.
 */

export {
  DATABASE_ROLES,
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  databaseUrlSchema,
  type DatabaseRole,
  type PoolOptions,
} from './config';

export { createDatabase, withClient, type VyraDatabase, type VyraDrizzle } from './pool';

export {
  MIGRATIONS_TABLE,
  checksumOf,
  loadMigrations,
  runMigrations,
  type Migration,
  type MigrationResult,
} from './migrate';

export {
  PLATFORM_TENANT_ID,
  SCOPE_GUC,
  TENANT_GUC,
  TenantContextRequiredError,
  TenantScopeWideningError,
  assertInTenantContext,
  currentScope,
  currentTenantId,
  readTenantGuc,
  withTenant,
  type TenantContextOptions,
  type TenantTransaction,
  type VyraScope,
} from './tenant-context';

export {
  NULLABLE_TENANT_TABLES,
  PLATFORM_OWNED_TABLES,
  checkFf01,
  checkNullableExceptions,
  type Ff01Violation,
} from './fitness/ff-01';

export {
  checkWebhookEventUniqueIndex,
  type Ff24Violation,
} from './fitness/ff-24';

export {
  checkKnowledgeChunkIndexing,
  type Ff05Violation,
} from './fitness/ff-05';

export {
  DomainEventTenantMismatchError,
  writeDomainEvent,
  type WriteDomainEventInput,
} from './outbox';

export {
  runRelayOnce,
  type OutboxPublisher,
  type PublishableDomainEvent,
  type RelayRunOptions,
  type RelayRunResult,
} from './outbox-relay';

export * as queue from './queue';

export {
  DEFAULT_IDEMPOTENCY_TTL_MS,
  IdempotencyKeyConflictError,
  withIdempotencyKey,
  type WithIdempotencyKeyParams,
} from './idempotency';

export {
  runReconciliationOnce,
  type ReconcileOneOutcome,
  type ReconciliationItem,
  type ReconciliationRunOptions,
  type ReconciliationRunResult,
  type ReconciliationSource,
} from './reconciliation';

export {
  recordWebhookEvent,
  type RecordWebhookEventInput,
  type RecordWebhookEventResult,
} from './webhook-events';

export {
  MISSING_TENANT_CONTEXT,
  consumeOnce,
  type ConsumeOnceOptions,
  type ConsumeOutcome,
  type JobHandler,
} from './worker-harness';

export * as schema from './schema';

export {
  countActiveSources,
  countChunksForSource,
  deleteSource,
  EmbeddingDimensionMismatchError,
  findActiveSourceByHash,
  findRetrievalTraceById,
  findSourceById,
  insertChunks,
  linkRetrievalTraceToContentItem,
  listSourcesByTenant,
  reassignChunks,
  recordContentHash,
  recordRetrievalTrace,
  registerAndEnqueueSource,
  registerSource,
  reprocessSource,
  retrieveChunks,
  SourceNotFoundError,
  supersedeSource,
  sumActiveDeclaredBytes,
  updateSourceStatus,
  type ChunkToInsert,
  type KnowledgeSourceRecord,
  type ListSourcesOptions,
  type RecordContentHashInput,
  type RecordRetrievalTraceInput,
  type RegisterSourceInput,
  type ReprocessSourceInput,
  type RetrievalTraceRecord,
  type RetrievedChunk,
  type RetrieveChunksInput,
  type UpdateSourceStatusInput,
} from './knowledge';

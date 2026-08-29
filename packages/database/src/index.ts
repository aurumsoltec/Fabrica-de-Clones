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

/**
 * Re-exported so a consumer (e.g. `apps/api`'s repositories) can type a
 * transaction client without taking its own dependency on `pg` — this
 * package is the sole sanctioned driver owner (architecture.md §2.2).
 */
export type { PoolClient } from 'pg';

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
  APPEND_ONLY_TABLES,
  checkFf11,
  type Ff11Violation,
} from './fitness/ff-11';

export {
  foldUsageBalance,
  type FoldableLedgerEntry,
  type LedgerEntryDirection,
  type LedgerEntryType,
  type UsageBalanceInput,
} from './usage/ledger';

export {
  getUsageBalance,
  type UsageBalance,
} from './usage/balance';

export {
  UsageCommitIsFinalError,
  adjustUsage,
  commitUsage,
  listLedgerEntries,
  releaseUsage,
  reserveUsage,
  type AdjustUsageInput,
  type AdjustUsageResult,
  type CommitUsageInput,
  type CommitUsageResult,
  type LedgerEntryPage,
  type ListLedgerEntriesOptions,
  type ReleaseUsageInput,
  type ReleaseUsageResult,
  type ReserveUsageInput,
  type ReserveUsageResult,
  type UsageLedgerEntryRow,
  type UsageReservationRow,
} from './usage/operations';

export {
  listProviderCosts,
  recordPlatformProviderCost,
  recordProviderCost,
  recordTenantProviderCost,
  type KnownProviderCostInput,
  type ListProviderCostsOptions,
  type ProviderCostEntryRow,
  type ProviderCostPage,
  type RecordProviderCostInput,
  type RecordProviderCostResult,
  type UnknownProviderCostInput,
} from './provider-cost/operations';

export {
  BALANCE_KINDS,
  PLATFORM_PROVIDERS,
  getProviderSnapshot,
  listProviderSnapshots,
  refreshProviderSnapshots,
  upsertProviderBalance,
  type BalanceKind,
  type PlatformProvider,
  type ProviderSnapshotRow,
  type UpsertProviderBalanceInput,
} from './provider-health/operations';

export {
  computeContribution,
  createSubscription,
  deriveEntitlement,
  getActiveBillingCycle,
  getBillingCycle,
  getCurrentSubscriptionForTenant,
  getEntitlement,
  getPlanByCode,
  getPlanById,
  getSubscription,
  isSubscriptionActiveState,
  listPlans,
  openBillingCycle,
  recordPaymentStatus,
  setContractedRevenue,
  type BillingCycleRow,
  type ContributionResult,
  type CreateSubscriptionInput,
  type EntitlementRow,
  type OpenBillingCycleInput,
  type PlanRow,
  type RecordPaymentStatusInput,
  type SetContractedRevenueInput,
  type SubscriptionRow,
} from './subscription/operations';


export {
  findConnectionsNearingExpiry,
  findSocialConnectionById,
  isConnectionHealthy,
  listSocialConnections,
  markConnectionExpiring,
  markConnectionInvalid,
  markConnectionRefreshed,
  revokeSocialConnection,
  upsertSocialConnection,
  type SocialConnectionRow,
  type SocialConnectionStatus,
  type SocialPlatform,
  type UpsertSocialConnectionInput,
} from './social/operations';

export {
  findExistingBuckets,
  insertPerformanceSnapshot,
  listPerformanceSnapshots,
  type InsertPerformanceSnapshotInput,
  type NormalizedMetrics,
  type PerformanceQueryFilter,
  type PerformanceSnapshotRow,
} from './performance/operations';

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
  RenderReconciliationSource,
  reconcileAllTenants,
  reconcileOneAttempt,
  findStuckIngestingItems,
  type RenderOutcome,
  type RenderReconciliationItem,
  type RenderReconciliationSourceOptions,
  type StuckIngestingItem,
} from './render-reconciliation';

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

export {
  DEFAULT_APPROVAL_POLICY,
  getApprovalPolicy,
  setApprovalPolicy,
  type ApprovalMode,
  type ApprovalPolicy,
  type SetApprovalPolicyInput,
} from './approval-policy';

export * as schema from './schema';

export {
  countActiveSources,
  countChunksForSource,
  deleteSource,
  EmbeddingDimensionMismatchError,
  findActiveSourceByHash,
  findChunksByIds,
  findRetrievalTraceById,
  findSourceById,
  insertChunks,
  linkRetrievalTraceToContentItem,
  listChunksForSource,
  listSourcesByTenant,
  listStatusHistory,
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
  type ChunkRecord,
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
  type SourceStatusHistoryEntry,
} from './knowledge';

export {
  NOTIFICATION_KINDS,
  createNotification,
  getNotification,
  listNotifications,
  markNotificationFailed,
  markNotificationSent,
  type CreateNotificationInput,
  type NotificationKind,
  type NotificationRow,
  type NotificationStatus,
} from './notification';

export {
  purgeExpiredAuditRecords,
  purgeExpiredIdempotencyKeys,
  purgeKnowledgeForClosedTenants,
  purgePublishedDomainEvents,
  purgeStalePerformanceRawPayloads,
  purgeStaleWebhookPayloads,
  runAllRetentionJobs,
  RETENTION_MANIFEST,
  type RetentionManifestEntry,
  type RetentionResult,
} from './retention';

/**
 * @vyra/contracts — the zero-I/O root (architecture.md §2.2).
 *
 * Zod schemas, DTOs, domain event payloads and error codes. This package
 * depends on nothing in the workspace and performs no I/O, which is what lets
 * `apps/api`, the three workers and `apps/web` share one definition instead of
 * three drifting copies (ADR-0002).
 *
 * Everything exported here is public API. The export surface is snapshot-tested
 * (P1.04 AC-4), so a breaking change is visible in review rather than at
 * runtime in another workspace.
 */

// Errors — api-contracts.md §1.1
export {
  ERROR_CODES,
  ERROR_CODE_STATUS,
  errorCodeSchema,
  isErrorCode,
  type ErrorCode,
} from './errors/error-codes';

export {
  PROBLEM_CONTENT_TYPE,
  problemDetailsSchema,
  validationIssueSchema,
  type ProblemDetails,
  type ValidationIssue,
} from './errors/problem-details';

// HTTP conventions — api-contracts.md §1
export {
  API_BASE_PATH,
  API_VERSION,
  CORRELATION_ID_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  correlationIdSchema,
  idempotencyKeySchema,
} from './http/headers';

export {
  PAGINATION_DEFAULT_LIMIT,
  PAGINATION_MAX_LIMIT,
  cursorPageSchema,
  cursorPaginationQuerySchema,
  type CursorPage,
  type CursorPaginationQuery,
} from './http/pagination';

// Provider contracts — provider-architecture.md §1 (P4.01)
export {
  PROVIDER_JOB_STATUSES,
  PROVIDER_VENDORS,
  capabilitySchema,
  capabilitySetSchema,
  providerJobRefSchema,
  providerJobStateSchema,
  providerRefSchema,
  providerVendorSchema,
  revocationResultSchema,
  type AssetStream,
  type Capability,
  type CapabilitySet,
  type ProviderJobRef,
  type ProviderJobState,
  type ProviderJobStatus,
  type ProviderRef,
  type ProviderVendor,
  type RevocationResult,
} from './providers/primitives';

export {
  CLONE_STATES,
  avatarSpecSchema,
  cloneSpecSchema,
  cloneStateSchema,
  deliveryRefSchema,
  embedRequestSchema,
  externalPostRefSchema,
  modelRequestSchema,
  modelResponseSchema,
  notificationRequestSchema,
  publishRequestSchema,
  rawMetricsSchema,
  renderRequestSchema,
  signedReadRequestSchema,
  signedReadSchema,
  synthesisRequestSchema,
  tokenSetSchema,
  uploadTargetRequestSchema,
  uploadTargetSchema,
  type AvatarSpec,
  type CloneSpec,
  type CloneState,
  type DeliveryRef,
  type EmbedRequest,
  type EmbeddingVector,
  type ExternalPostRef,
  type ModelRequest,
  type ModelResponse,
  type NotificationRequest,
  type PublishRequest,
  type RawMetrics,
  type RenderRequest,
  type SignedRead,
  type SignedReadRequest,
  type SynthesisRequest,
  type TokenSet,
  type UploadTarget,
  type UploadTargetRequest,
} from './providers/requests';

// Provider error taxonomy — provider-architecture.md §5 (P4.02)
export {
  ALARMING_ERROR_CLASSES,
  BREAKER_ELIGIBLE_ERROR_CLASSES,
  PROVIDER_ERROR_CLASSES,
  RETRYABLE_ERROR_CLASSES,
  isAlarming,
  isBreakerEligible,
  isRetryable,
  isTerminalWithoutGeneration,
  providerErrorClassSchema,
  providerFailureSchema,
  type ProviderErrorClass,
  type ProviderFailure,
} from './providers/errors';

// Generation-path idempotency declarations — architecture.md §7, FF-28 (P7.09)
export {
  GENERATION_IDEMPOTENCY_SURFACES,
  GENERATION_PATHS,
  generationIdempotencySurfaceSchema,
  type GenerationIdempotencySurface,
  type GenerationPathDeclaration,
} from './generation/generation-paths';

// Domain events — architecture.md §6
export {
  DOMAIN_EVENT_NAMES,
  domainEventEnvelopeSchema,
  domainEventNameSchema,
  domainEventSchema,
  type DomainEvent,
  type DomainEventEnvelope,
  type DomainEventName,
  type DomainEventPayloads,
  type PayloadOf,
} from './events/domain-event';

// Knowledge engine — knowledge-engine.md §1, §2 (P9.01)
export {
  KNOWLEDGE_FAILURE_REASONS,
  KNOWLEDGE_SOURCE_KINDS,
  KNOWLEDGE_SOURCE_ORIGINS,
  KNOWLEDGE_SOURCE_STATUSES,
  knowledgeFailureReasonSchema,
  knowledgeSourceKindSchema,
  knowledgeSourceOriginSchema,
  knowledgeSourceStatusSchema,
  type KnowledgeFailureReason,
  type KnowledgeSourceKind,
  type KnowledgeSourceOrigin,
  type KnowledgeSourceStatus,
} from './knowledge/primitives';

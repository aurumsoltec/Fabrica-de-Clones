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
  providerBalanceKindSchema,
  providerBalanceSchema,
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
  type ProviderBalance,
  type ProviderBalanceKind,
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

// Auth — prd.md §3.1, security-architecture.md §2, §7 (P3.06)
export {
  ALL_ROLES,
  INTERNAL_ROLES,
  TENANT_ROLES,
  internalRoleSchema,
  isInternalRole,
  isRole,
  isTenantRole,
  roleSchema,
  tenantRoleSchema,
  type InternalRole,
  type Role,
  type TenantRole,
} from './auth/roles';

export {
  loginRequestSchema,
  loginResponseSchema,
  mfaChallengeRequestSchema,
  mfaConfirmRequestSchema,
  roleChangeRequestSchema,
  sessionInfoSchema,
  totpCodeSchema,
  type LoginRequest,
  type LoginResponse,
  type MfaChallengeRequest,
  type MfaConfirmRequest,
  type RoleChangeRequest,
  type SessionInfo,
} from './auth/requests';

// Governance and identity assets — domain-model.md §2, §3, §4 (P5)
export {
  CONSENT_PROPAGATION_STATES,
  consentPropagationStateSchema,
  consentProhibitedUsesSchema,
  consentScopeSchema,
  consentStatusSchema,
  createIdentityOwnerRequestSchema,
  grantConsentRequestSchema,
  revokeConsentRequestSchema,
  studioListConsentsQuerySchema,
  studioConsentsResponseSchema,
  type ConsentPropagationState,
  type ConsentProhibitedUses,
  type ConsentScope,
  type ConsentStatus,
  type CreateIdentityOwnerRequest,
  type GrantConsentRequest,
  type RevokeConsentRequest,
  type StudioListConsentsQuery,
  type StudioConsentsResponse,
} from './governance/consent';

export {
  IDENTITY_ELEMENTS,
  identityElementSchema,
  identityVersionSchema,
  setIdentityVersionRequestSchema,
  type IdentityElement,
  type IdentityVersionView,
  type SetIdentityVersionRequest,
} from './governance/digital-identity';

export {
  DIGITAL_TWIN_STATUSES,
  digitalTwinStatusSchema,
  provisionDigitalTwinRequestSchema,
  type DigitalTwinStatus,
  type ProvisionDigitalTwinRequest,
} from './governance/digital-twin';

export {
  VOICE_CLONE_KINDS,
  VOICE_CLONE_STATUSES,
  VOICE_VERIFICATION_STATES,
  createVoiceCloneRequestSchema,
  voiceCloneKindSchema,
  voiceCloneStatusSchema,
  voiceVerificationStateSchema,
  type CreateVoiceCloneRequest,
  type VoiceCloneKind,
  type VoiceCloneStatus,
  type VoiceVerificationState,
} from './governance/voice-clone';

export {
  digitalTwinAndVoiceStatusSchema,
  type DigitalTwinAndVoiceStatus,
} from './governance/status';

// Generation-path idempotency declarations — architecture.md §7, FF-28 (P7.09)
export {
  GENERATION_IDEMPOTENCY_SURFACES,
  GENERATION_PATHS,
  generationIdempotencySurfaceSchema,
  type GenerationIdempotencySurface,
  type GenerationPathDeclaration,
} from './generation/generation-paths';

// Content — domain-model.md §6, prd.md §8.1, workflows-state-machines.md §2.1 (P8.01, P8.02)
export {
  createContentRequestSchema,
  contentRequestSchema,
  type CreateContentRequest,
  type ContentRequestView,
} from './content/content-request';

export {
  CONTENT_ITEM_STATES,
  CONTENT_ITEM_BLOCKED_REASONS,
  contentItemStateSchema,
  contentItemBlockedReasonSchema,
  contentItemSchema,
  contentItemDetailSchema,
  listContentItemsQuerySchema,
  type ContentItemState,
  type ContentItemBlockedReason,
  type ContentItemView,
  type ContentItemDetailView,
  type ListContentItemsQuery,
} from './content/content-item';

// ADR-0036 — GET /content-items/{id}/script (P15.06 dependency closure)
export {
  scriptProvenanceSchema,
  scriptStatusSchema,
  scriptRevisionSummarySchema,
  scriptDetailSchema,
  studioScriptQuerySchema,
  studioUpdateScriptRequestSchema,
  scriptLockRequestSchema,
  scriptLockStateSchema,
  type ScriptProvenance,
  type ScriptRevisionSummary,
  type ScriptDetailView,
  type StudioScriptQuery,
  type StudioUpdateScriptRequest,
  type ScriptLockRequest,
  type ScriptLockState,
} from './content/script';

export {
  studioGenerationAttemptSummarySchema,
  studioGenerationAttemptsQuerySchema,
  studioGenerationAttemptsResponseSchema,
  type StudioGenerationAttemptSummary,
  type StudioGenerationAttemptsQuery,
  type StudioGenerationAttemptsResponse,
} from './content/generation-attempt';

export {
  studioQaChecklistItemSchema,
  studioQaChecklistQuerySchema,
  studioQaChecklistResponseSchema,
  type StudioQaChecklistItem,
  type StudioQaChecklistQuery,
  type StudioQaChecklistResponse,
} from './content/qa-checklist';

export {
  qaVerdictRequestSchema,
  qaClaimRequestSchema,
  qaClaimStateSchema,
  rejectRequestSchema,
  scheduleContentItemRequestSchema,
  studioScheduleContentItemRequestSchema,
  studioCancelScheduleQuerySchema,
  studioRescheduleRequestSchema,
  type QaVerdictRequest,
  type QaClaimRequest,
  type QaClaimState,
  type RejectRequest,
  type ScheduleContentItemRequest,
  type StudioScheduleContentItemRequest,
  type StudioCancelScheduleQuery,
  type StudioRescheduleRequest,
} from './content/workflow-actions';

export {
  calendarEntrySchema,
  calendarQuerySchema,
  calendarResponseSchema,
  studioCalendarQuerySchema,
  studioCalendarEntrySchema,
  studioCalendarResponseSchema,
  type CalendarEntry,
  type CalendarQuery,
  type CalendarResponse,
  type StudioCalendarQuery,
  type StudioCalendarEntry,
  type StudioCalendarResponse,
} from './content/calendar';

// Social publishing — social-publishing.md, api-contracts.md §3.7 (P13)
export {
  SOCIAL_CONNECTION_STATUSES,
  SOCIAL_PLATFORMS,
  oauthCallbackQuerySchema,
  socialConnectionListResponseSchema,
  socialConnectionStatusSchema,
  socialConnectionViewSchema,
  socialPlatformSchema,
  startOAuthResponseSchema,
  studioSocialConnectionsQuerySchema,
  type OAuthCallbackQuery,
  type SocialConnectionListResponse,
  type SocialConnectionStatus,
  type SocialConnectionView,
  type SocialPlatform,
  type StartOAuthResponse,
  type StudioSocialConnectionsQuery,
} from './social/connections';

// Performance — performance.md, api-contracts.md §3.5 (P14)
export {
  performanceEntrySchema,
  performanceQuerySchema,
  performanceResponseSchema,
  studioPerformanceQuerySchema,
  studioPerformanceEntrySchema,
  studioPerformanceResponseSchema,
  type PerformanceEntry,
  type PerformanceQuery,
  type PerformanceResponse,
  type StudioPerformanceQuery,
  type StudioPerformanceEntry,
  type StudioPerformanceResponse,
} from './content/performance';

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

// Intelligence engine — intelligence-engine.md §2, §3 (P10.05, P10.06)
export {
  MODEL_REF_TIERS,
  TASK_NAMES,
  modelRefTierSchema,
  qualityProfileSchema,
  taskNameSchema,
  type ModelRefTier,
  type QualityProfile,
  type TaskName,
} from './intelligence/task';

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

// P15 — Portal knowledge-source request/response shapes (api-contracts.md §3.6/§4)
export {
  uploadUrlRequestSchema,
  uploadUrlResponseSchema,
  registerKnowledgeSourceRequestSchema,
  knowledgeSourceViewSchema,
  listKnowledgeSourcesQuerySchema,
  studioListKnowledgeSourcesQuerySchema,
  studioUploadUrlRequestSchema,
  studioRegisterKnowledgeSourceRequestSchema,
  studioSourceChunksQuerySchema,
  studioSourceChunkViewSchema,
  studioSourceChunksResponseSchema,
  studioSourceHistoryEntrySchema,
  type UploadUrlRequest,
  type UploadUrlResponse,
  type RegisterKnowledgeSourceRequest,
  type KnowledgeSourceView,
  type ListKnowledgeSourcesQuery,
  type StudioListKnowledgeSourcesQuery,
  type StudioUploadUrlRequest,
  type StudioRegisterKnowledgeSourceRequest,
  type StudioSourceChunksQuery,
  type StudioSourceChunkView,
  type StudioSourceChunksResponse,
  type StudioSourceHistoryEntry,
} from './knowledge/requests';

// ADR-0036 — GET /studio/retrieval-traces/{id} (P15.12 dependency closure)
export {
  retrievedChunkViewSchema,
  retrievalTraceDetailSchema,
  studioRetrievalTraceQuerySchema,
  type RetrievedChunkView,
  type RetrievalTraceDetailView,
  type StudioRetrievalTraceQuery,
} from './knowledge/retrieval-trace';

// P16.06 — in-app notification read route (OQ-P16-02, api-contracts.md §3.9)
export {
  NOTIFICATION_KINDS,
  notificationKindSchema,
  NOTIFICATION_STATUSES,
  notificationStatusSchema,
  notificationViewSchema,
  notificationListResponseSchema,
  type NotificationKind,
  type NotificationStatus,
  type NotificationView,
  type NotificationListResponse,
} from './notifications/notification';

// P15 — media asset metadata + signed URL (api-contracts.md §3.4)
export {
  mediaAssetViewSchema,
  downloadUrlResponseSchema,
  studioContentItemMediaQuerySchema,
  type MediaAssetView,
  type DownloadUrlResponse,
  type StudioContentItemMediaQuery,
} from './content/media';

// P15 — commercial: plans, subscriptions, usage, provider costs (api-contracts.md §3.5/§5)
export {
  planViewSchema,
  subscriptionStatusSchema,
  paymentStatusSchema,
  subscriptionViewSchema,
  portalSubscriptionResponseSchema,
  createSubscriptionRequestSchema,
  updatePaymentStatusRequestSchema,
  usageCycleResponseSchema,
  usageLedgerEntryViewSchema,
  controlUsageQuerySchema,
  controlUsageResponseSchema,
  usageAdjustmentRequestSchema,
  providerCostEntryViewSchema,
  controlProviderCostsQuerySchema,
  contributionViewSchema,
  setContractedRevenueRequestSchema,
  type PlanView,
  type SubscriptionView,
  type PortalSubscriptionResponse,
  type CreateSubscriptionRequest,
  type UpdatePaymentStatusRequest,
  type UsageCycleResponse,
  type UsageLedgerEntryView,
  type ControlUsageQuery,
  type ControlUsageResponse,
  type UsageAdjustmentRequest,
  type ProviderCostEntryView,
  type ControlProviderCostsQuery,
  type ContributionView,
  type SetContractedRevenueRequest,
} from './commercial/requests';

export {
  providerOperationalSnapshotSchema,
  controlProviderHealthResponseSchema,
  controlProviderBalanceResponseSchema,
  type ProviderOperationalSnapshotView,
  type ControlProviderHealthResponse,
  type ControlProviderBalanceResponse,
} from './commercial/provider-health';

// P15 — Studio internal resources (api-contracts.md §4)
export {
  studioTenantViewSchema,
  studioListContentItemsQuerySchema,
  studioQueueDepthSchema,
  sqsQueueMetricsSchema,
  studioQueuesResponseSchema,
  studioQaQueueItemSchema,
  studioQaQueueResponseSchema,
  studioIngestionRetryRequestSchema,
  studioReconcileGenerationAttemptRequestSchema,
  studioReconcileOutcomeSchema,
  studioReconcileResponseSchema,
  STUDIO_GENERATION_JOB_STATES,
  studioGenerationJobLegalActionSchema,
  studioGenerationJobSchema,
  studioGenerationJobsResponseSchema,
  studioListContentRequestsQuerySchema,
  studioTenantScopeQuerySchema,
  STUDIO_QUEUE_NAMES,
  studioQueueNameSchema,
  studioDlqMessageSchema,
  studioDlqMessagesResponseSchema,
  studioCapabilitySchema,
  studioDigitalTwinViewSchema,
  studioDigitalTwinsResponseSchema,
  studioVoiceCloneViewSchema,
  studioVoiceClonesResponseSchema,
  studioUnscheduledItemSchema,
  studioUnscheduledItemsResponseSchema,
  studioIdentityVersionSchema,
  studioIdentityVersionsResponseSchema,
  type StudioUnscheduledItem,
  type StudioUnscheduledItemsResponse,
  type StudioIdentityVersion,
  type StudioIdentityVersionsResponse,
  type StudioListContentRequestsQuery,
  type StudioTenantScopeQuery,
  type StudioDlqMessage,
  type StudioDlqMessagesResponse,
  type StudioQueueName,
  type StudioCapability,
  type StudioDigitalTwinView,
  type StudioDigitalTwinsResponse,
  type StudioVoiceCloneView,
  type StudioVoiceClonesResponse,
  type StudioTenantView,
  type StudioListContentItemsQuery,
  type StudioQueueDepth,
  type SqsQueueMetrics,
  type StudioQueuesResponse,
  type StudioQaQueueItem,
  type StudioQaQueueResponse,
  type StudioIngestionRetryRequest,
  type StudioReconcileGenerationAttemptRequest,
  type StudioReconcileOutcome,
  type StudioReconcileResponse,
  type StudioGenerationJobState,
  type StudioGenerationJobLegalAction,
  type StudioGenerationJob,
  type StudioGenerationJobsResponse,
} from './studio/requests';

// P15 — Control administration: tenants, audit (api-contracts.md §5)
export {
  controlTenantViewSchema,
  createTenantRequestSchema,
  tenantStatusUpdateRequestSchema,
  auditRecordViewSchema,
  controlAuditQuerySchema,
  controlAuditResponseSchema,
  studioAuditQuerySchema,
  studioAuditResponseSchema,
  controlIntegrationsQuerySchema,
  controlIntegrationsResponseSchema,
  controlUserViewSchema,
  controlUsersResponseSchema,
  type ControlTenantView,
  type CreateTenantRequest,
  type TenantStatusUpdateRequest,
  type AuditRecordView,
  type ControlAuditQuery,
  type ControlAuditResponse,
  type StudioAuditQuery,
  type StudioAuditResponse,
  type ControlIntegrationsQuery,
  type ControlIntegrationsResponse,
  type ControlUserView,
  type ControlUsersResponse,
} from './control/requests';

// Registers the P8 event payloads onto `DomainEventPayloads` via declaration
// merging — import-for-side-effect so every consumer of `@vyra/contracts`
// gets the merge, not only files that happen to import it directly.
import './events/content-events';

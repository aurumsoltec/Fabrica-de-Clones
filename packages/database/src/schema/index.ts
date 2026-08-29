/**
 * Drizzle schema barrel — `database-schema.md` §3.
 *
 * Later epics add their own tables and must carry `tenant_id` plus an RLS
 * policy; FF-01 (P2.08) enumerates the live schema and enforces it.
 */
export {
  membership, portalRole, tenant, tenantStatus,
  type Membership, type Tenant,
} from './tenancy';

export {
  auditRecord, internalRole, session, user, userStatus, userType,
  type AuditRecord, type InternalRoleValue, type Session, type User,
} from './identity';

export {
  consent,
  consentPropagationState,
  identityOwner,
  identityOwnerGrant,
  type Consent,
  type IdentityOwner,
  type IdentityOwnerGrant,
} from './governance';

export {
  usageEntryDirection, usageEntryType, usageLedgerEntry, usageReservation,
  usageReservationStatus,
  type UsageEntryDirection, type UsageEntryType, type UsageLedgerEntry,
  type UsageReservation, type UsageReservationStatus,
} from './usage';

export {
  providerCostEntry, providerCostSource,
  type ProviderCostEntry, type ProviderCostSource,
} from './provider-cost';

export {
  providerOperationalSnapshot,
  type ProviderOperationalSnapshot,
} from './provider-health';

export {
  billingCycle, billingCycleStatus, entitlement, paymentStatus, plan,
  subscription, subscriptionStatus,
  type BillingCycle, type BillingCycleStatus, type Entitlement, type Plan,
  type PaymentStatus, type Subscription, type SubscriptionStatus,
} from './commercial';

export {
  domainEvent,
  type DomainEventRow,
} from './outbox';

export {
  idempotencyKey,
  type IdempotencyKeyRow,
} from './idempotency';

export {
  webhookEvent,
  type WebhookEventRow,
} from './webhook';

export {
  briefing,
  contentItem,
  contentItemBlockedReason,
  contentItemState,
  contentRequest,
  contextSnapshot,
  mediaAsset,
  mediaAssetKind,
  script,
  scriptStatus,
  type Briefing,
  type ContentItem,
  type ContentRequest,
  type ContextSnapshot,
  type MediaAsset,
  type Script,
} from './content';

export {
  assetIngestion,
  assetIngestionState,
  generationAttempt,
  generationAttemptKind,
  generationAttemptStatus,
  qaPolicy,
  qaRecord,
  qaVerdict,
  renderJob,
  type AssetIngestion,
  type GenerationAttempt,
  type QaRecord,
  type RenderJob,
} from './generation';

export {
  scheduledPublication,
  scheduledPublicationMode,
  scheduledPublicationStatus,
  type ScheduledPublication,
} from './publication';

export {
  approvalMode,
  tenantApprovalPolicy,
  type TenantApprovalPolicy,
} from './approval-policy';

export {
  campaign,
  socialConnection,
  socialConnectionStatus,
  socialPlatform,
  type Campaign,
  type SocialConnection,
} from './social';

export {
  performanceSnapshot,
  type PerformanceSnapshot,
} from './performance';

export {
  brandComplianceCheck,
  brandComplianceVerdict,
  modelPolicy,
  promptTemplate,
  promptVersion,
  type BrandComplianceCheck,
  type ModelPolicy,
  type PromptTemplate,
  type PromptVersion,
} from './intelligence';

export {
  knowledgeChunk,
  knowledgeFailureReason,
  knowledgeSource,
  knowledgeSourceKind,
  knowledgeSourceOrigin,
  knowledgeSourceStatus,
  retrievalTrace,
  type KnowledgeChunkRow,
  type KnowledgeSourceRow,
  type RetrievalTraceRow,
} from './knowledge';

export {
  notification,
  notificationKind,
  notificationStatus,
  type NotificationRow,
} from './notification';

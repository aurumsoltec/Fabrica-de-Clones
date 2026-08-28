import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as contracts from '../src/index';

/**
 * P1.04 AC-4 — "The package's public export surface is snapshot-tested so a
 * breaking change is visible in review."
 *
 * The snapshot is written inline rather than in a `.snap` file: a reviewer sees
 * the removed symbol in the diff of this file, which is the entire point. An
 * addition is a one-line diff; a removal or rename is a breaking change and
 * must be argued for in review.
 */

/** Runtime (value) exports. Type-only exports are asserted separately below. */
const EXPECTED_RUNTIME_EXPORTS = [
  'ALARMING_ERROR_CLASSES',
  'ALL_ROLES',
  'API_BASE_PATH',
  'API_VERSION',
  'BREAKER_ELIGIBLE_ERROR_CLASSES',
  'CLONE_STATES',
  'CONSENT_PROPAGATION_STATES',
  'CONTENT_ITEM_BLOCKED_REASONS',
  'CONTENT_ITEM_STATES',
  'CORRELATION_ID_HEADER',
  'DIGITAL_TWIN_STATUSES',
  'DOMAIN_EVENT_NAMES',
  'ERROR_CODES',
  'ERROR_CODE_STATUS',
  'GENERATION_IDEMPOTENCY_SURFACES',
  'GENERATION_PATHS',
  'IDEMPOTENCY_KEY_HEADER',
  'IDENTITY_ELEMENTS',
  'INTERNAL_ROLES',
  'KNOWLEDGE_FAILURE_REASONS',
  'KNOWLEDGE_SOURCE_KINDS',
  'KNOWLEDGE_SOURCE_ORIGINS',
  'KNOWLEDGE_SOURCE_STATUSES',
  'MODEL_REF_TIERS',
  'PAGINATION_DEFAULT_LIMIT',
  'PAGINATION_MAX_LIMIT',
  'PROBLEM_CONTENT_TYPE',
  'PROVIDER_ERROR_CLASSES',
  'PROVIDER_JOB_STATUSES',
  'PROVIDER_VENDORS',
  'RETRYABLE_ERROR_CLASSES',
  'SOCIAL_CONNECTION_STATUSES',
  'SOCIAL_PLATFORMS',
  'TASK_NAMES',
  'TENANT_ROLES',
  'VOICE_CLONE_KINDS',
  'VOICE_CLONE_STATUSES',
  'VOICE_VERIFICATION_STATES',
  'avatarSpecSchema',
  'calendarEntrySchema',
  'calendarQuerySchema',
  'calendarResponseSchema',
  'capabilitySchema',
  'capabilitySetSchema',
  'cloneSpecSchema',
  'cloneStateSchema',
  'consentProhibitedUsesSchema',
  'consentPropagationStateSchema',
  'consentScopeSchema',
  'consentStatusSchema',
  'contentItemBlockedReasonSchema',
  'contentItemSchema',
  'contentItemStateSchema',
  'contentRequestSchema',
  'correlationIdSchema',
  'createContentRequestSchema',
  'createIdentityOwnerRequestSchema',
  'createVoiceCloneRequestSchema',
  'cursorPageSchema',
  'cursorPaginationQuerySchema',
  'deliveryRefSchema',
  'digitalTwinAndVoiceStatusSchema',
  'digitalTwinStatusSchema',
  'domainEventEnvelopeSchema',
  'domainEventNameSchema',
  'domainEventSchema',
  'embedRequestSchema',
  'errorCodeSchema',
  'externalPostRefSchema',
  'generationIdempotencySurfaceSchema',
  'grantConsentRequestSchema',
  'idempotencyKeySchema',
  'identityElementSchema',
  'identityVersionSchema',
  'internalRoleSchema',
  'isAlarming',
  'isBreakerEligible',
  'isErrorCode',
  'isInternalRole',
  'isRetryable',
  'isRole',
  'isTenantRole',
  'isTerminalWithoutGeneration',
  'knowledgeFailureReasonSchema',
  'knowledgeSourceKindSchema',
  'knowledgeSourceOriginSchema',
  'knowledgeSourceStatusSchema',
  'listContentItemsQuerySchema',
  'loginRequestSchema',
  'loginResponseSchema',
  'mfaChallengeRequestSchema',
  'mfaConfirmRequestSchema',
  'modelRefTierSchema',
  'modelRequestSchema',
  'modelResponseSchema',
  'notificationRequestSchema',
  'oauthCallbackQuerySchema',
  'performanceEntrySchema',
  'performanceQuerySchema',
  'performanceResponseSchema',
  'problemDetailsSchema',
  'providerErrorClassSchema',
  'providerFailureSchema',
  'providerJobRefSchema',
  'providerJobStateSchema',
  'providerRefSchema',
  'providerVendorSchema',
  'provisionDigitalTwinRequestSchema',
  'publishRequestSchema',
  'qaVerdictRequestSchema',
  'qualityProfileSchema',
  'rawMetricsSchema',
  'rejectRequestSchema',
  'renderRequestSchema',
  'revocationResultSchema',
  'revokeConsentRequestSchema',
  'roleChangeRequestSchema',
  'roleSchema',
  'scheduleContentItemRequestSchema',
  'sessionInfoSchema',
  'setIdentityVersionRequestSchema',
  'signedReadRequestSchema',
  'signedReadSchema',
  'socialConnectionListResponseSchema',
  'socialConnectionStatusSchema',
  'socialConnectionViewSchema',
  'socialPlatformSchema',
  'startOAuthResponseSchema',
  'synthesisRequestSchema',
  'taskNameSchema',
  'tenantRoleSchema',
  'tokenSetSchema',
  'totpCodeSchema',
  'uploadTargetRequestSchema',
  'uploadTargetSchema',
  'validationIssueSchema',
  'voiceCloneKindSchema',
  'voiceCloneStatusSchema',
  'voiceVerificationStateSchema',
];

/** Type-only exports, asserted against the source of the barrel file. */
const EXPECTED_TYPE_EXPORTS = [
  'AssetStream',
  'AvatarSpec',
  'CalendarEntry',
  'CalendarQuery',
  'CalendarResponse',
  'Capability',
  'CapabilitySet',
  'CloneSpec',
  'CloneState',
  'ConsentProhibitedUses',
  'ConsentPropagationState',
  'ConsentScope',
  'ConsentStatus',
  'ContentItemBlockedReason',
  'ContentItemState',
  'ContentItemView',
  'ContentRequestView',
  'CreateContentRequest',
  'CreateIdentityOwnerRequest',
  'CreateVoiceCloneRequest',
  'CursorPage',
  'CursorPaginationQuery',
  'DeliveryRef',
  'DigitalTwinAndVoiceStatus',
  'DigitalTwinStatus',
  'DomainEvent',
  'DomainEventEnvelope',
  'DomainEventName',
  'DomainEventPayloads',
  'EmbedRequest',
  'EmbeddingVector',
  'ErrorCode',
  'ExternalPostRef',
  'GenerationIdempotencySurface',
  'GenerationPathDeclaration',
  'GrantConsentRequest',
  'IdentityElement',
  'IdentityVersionView',
  'InternalRole',
  'KnowledgeFailureReason',
  'KnowledgeSourceKind',
  'KnowledgeSourceOrigin',
  'KnowledgeSourceStatus',
  'ListContentItemsQuery',
  'LoginRequest',
  'LoginResponse',
  'MfaChallengeRequest',
  'MfaConfirmRequest',
  'ModelRefTier',
  'ModelRequest',
  'ModelResponse',
  'NotificationRequest',
  'OAuthCallbackQuery',
  'PayloadOf',
  'PerformanceEntry',
  'PerformanceQuery',
  'PerformanceResponse',
  'ProblemDetails',
  'ProviderErrorClass',
  'ProviderFailure',
  'ProviderJobRef',
  'ProviderJobState',
  'ProviderJobStatus',
  'ProviderRef',
  'ProviderVendor',
  'ProvisionDigitalTwinRequest',
  'PublishRequest',
  'QaVerdictRequest',
  'QualityProfile',
  'RawMetrics',
  'RejectRequest',
  'RenderRequest',
  'RevocationResult',
  'RevokeConsentRequest',
  'Role',
  'RoleChangeRequest',
  'ScheduleContentItemRequest',
  'SessionInfo',
  'SetIdentityVersionRequest',
  'SignedRead',
  'SignedReadRequest',
  'SocialConnectionListResponse',
  'SocialConnectionStatus',
  'SocialConnectionView',
  'SocialPlatform',
  'StartOAuthResponse',
  'SynthesisRequest',
  'TaskName',
  'TenantRole',
  'TokenSet',
  'UploadTarget',
  'UploadTargetRequest',
  'ValidationIssue',
  'VoiceCloneKind',
  'VoiceCloneStatus',
  'VoiceVerificationState',
];

describe('public export surface snapshot (AC-4)', () => {
  it('exports exactly the expected runtime symbols', () => {
    expect(Object.keys(contracts).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
  });

  it('exports exactly the expected types', () => {
    const barrel = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    const declared = [...barrel.matchAll(/\btype\s+(\w+),?/g)].map((m) => m[1]).sort();
    expect([...new Set(declared)]).toEqual(EXPECTED_TYPE_EXPORTS);
  });

  it('every runtime export is defined', () => {
    for (const name of EXPECTED_RUNTIME_EXPORTS) {
      expect(
        (contracts as Record<string, unknown>)[name],
        `${name} is exported but undefined`,
      ).toBeDefined();
    }
  });
});

describe('Zod is the single schema authority (AC-1)', () => {
  it('no workspace depends on a parallel validation library', () => {
    const PARALLEL = [
      'joi',
      'yup',
      'ajv',
      'superstruct',
      'io-ts',
      'valibot',
      'class-validator',
      'class-transformer',
      'runtypes',
      'myzod',
      '@sinclair/typebox',
    ];
    const roots = ['packages/contracts', 'packages/config', 'apps/api'];
    for (const root of roots) {
      const pkg = JSON.parse(
        readFileSync(join(process.cwd(), root, 'package.json'), 'utf8'),
      ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      const all = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const lib of PARALLEL) {
        expect(
          Object.keys(all),
          `${root} must not introduce "${lib}" alongside Zod (P1.04 AC-1)`,
        ).not.toContain(lib);
      }
    }
  });

  it('contracts depends on zod and on nothing else', () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), 'packages/contracts/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(['zod']);
  });
});

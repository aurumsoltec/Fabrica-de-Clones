/**
 * Drizzle schema barrel — `database-schema.md` §3.
 *
 * Later epics add their own tables and must carry `tenant_id` plus an RLS
 * policy; FF-01 (P2.08) enumerates the live schema and enforces it.
 */
export {
  membership, membershipRole, tenant, tenantStatus,
  type Membership, type Tenant,
} from './tenancy';

export {
  auditRecord, session, user, userStatus, userType,
  type AuditRecord, type Session, type User,
} from './identity';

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

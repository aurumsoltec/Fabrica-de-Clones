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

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
  billingCycle, billingCycleStatus, entitlement, paymentStatus, plan,
  subscription, subscriptionStatus,
  type BillingCycle, type BillingCycleStatus, type Entitlement, type Plan,
  type PaymentStatus, type Subscription, type SubscriptionStatus,
} from './commercial';

/**
 * Drizzle schema barrel.
 *
 * Tables are declared per `database-schema.md` §3. P2.03 adds `tenant` and
 * `membership`. `user`/`session` (P2.04), the RLS sweep (P2.05) and
 * `audit_record` (P2.07) follow. Later epics add their own tables and must
 * carry `tenant_id` plus an RLS policy, which FF-01 (P2.08) enforces.
 */
export {
  membership,
  membershipRole,
  tenant,
  tenantStatus,
  type Membership,
  type Tenant,
} from './tenancy';

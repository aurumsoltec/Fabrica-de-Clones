/**
 * Drizzle schema barrel.
 *
 * Tables are declared per `database-schema.md` §3. P2.03 adds `tenant` and
 * `membership`, P2.04 adds `user` and `session`, P2.07 adds `audit_record`.
 * Later epics add their own tables and must carry `tenant_id` plus an RLS
 * policy, which FF-01 (P2.08) enforces.
 */
export {};

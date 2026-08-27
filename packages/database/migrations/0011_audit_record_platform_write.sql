-- 0011 — widen audit_record's WRITE policy for platform-scoped actions that
-- already know a real tenant_id (P5 — discovered immediately after 0010).
--
-- Fixing 0010 (portalTenantId now actually resolves a real tenant under
-- platform scope) exposed a second, adjacent gap: identity/application/
-- login.service.ts writes the `login_succeeded` audit record in the SAME
-- platform-scoped transaction as session creation, and now correctly passes
-- a non-null `tenantId` once it is resolved. `session`'s WITH CHECK was
-- already fully widened for platform scope by migration 0005 (both null-
-- and real-tenant rows), for the documented reason "the code path ...
-- is the root of trust ... not a downstream consumer of an already-
-- established tenant context" — migration 0005 explicitly left
-- `audit_record` narrower because, at the time, no platform-scoped path
-- wrote a real tenant_id to it. Login's audit write is exactly that path
-- now that 0010 fixed the upstream lookup, so the same widening applies
-- here for the same reason.
--
-- Deliberately narrower than migration 0005's session precedent: only
-- WITH CHECK (write) is widened here, not USING (read) — nothing yet needs
-- platform scope to read another tenant's audit rows, and read visibility
-- is the more sensitive of the two, so it stays at its original, narrower
-- shape until a real path needs otherwise. `provider_cost_entry` is
-- unaffected: no platform-scoped path writes a real tenant_id to it.
ALTER POLICY audit_record_isolation ON audit_record
  WITH CHECK (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR current_setting('vyra.scope', true) = 'platform'
  );

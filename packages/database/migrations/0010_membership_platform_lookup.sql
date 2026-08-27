-- 0010 — widen membership's read policy for the portal-login tenant lookup
-- (P5 — discovered while wiring session.tenantId-dependent portal routes).
--
-- Same precedent as migration 0005 (session): resolving which tenant a
-- user's `portal_user` membership belongs to is exactly what
-- identity/application/login.service.ts's `portalTenantId` does *before*
-- that tenant is known — while running in platform scope (`uow.run(null,
-- ...)`), because login has no tenant context to run under yet. Under
-- migration 0002's original policy, that query saw zero rows under RLS
-- (platform scope only matched the all-zero sentinel tenant id), so every
-- portal session's `tenant_id` was silently persisted as NULL — the same
-- class of bug migration 0005 fixed for `session` itself, for the identical
-- reason: "the code path that performs a token lookup is the root of trust
-- ... not a downstream consumer of an already-established tenant context."
--
-- WITH CHECK is deliberately left untouched: platform scope may now *read*
-- across tenants for this bootstrap lookup, but writing a membership row
-- still requires the correct tenant context — this is a narrower widening
-- than session's (read-only), and does not touch database-schema.md §2.1's
-- nullable-tenant-id allowlist: membership.tenant_id stays NOT NULL: this is
-- a read-visibility exception for one already-established, load-bearing
-- platform bootstrap query, not a new class of nullable-tenant table.
ALTER POLICY membership_tenant_isolation ON membership
  USING (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR current_setting('vyra.scope', true) = 'platform'
  );

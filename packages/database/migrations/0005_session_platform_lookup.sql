-- 0005 — widen the platform branch of session's RLS policy for token lookup
-- (P3.02).
--
-- Resolving a session by its hashed token happens *before* the caller's
-- tenant is known — that is what the lookup is establishing. The §2.1 policy
-- as shipped by P2.05 only let `vyra.scope = 'platform'` see NULL-tenant
-- sessions, which works for login (no tenant chosen yet) and internal staff
-- (who never acquire one) but not for resolving an *existing* portal-user
-- session, which does carry a real `tenant_id`.
--
-- `session` is the authentication primitive itself: the code path that
-- performs a token lookup is the root of trust session-based auth rests on,
-- not a downstream consumer of an already-established tenant context. It is
-- therefore the one nullable-tenant table (of the three in §2.1) where the
-- platform branch is widened to every row, not only NULL-tenant ones —
-- for both read (`USING`) and write (`WITH CHECK`): P3.02's administrator
-- revocation path (EX-P3-01) updates a *portal user's* session — a row that
-- does carry a real tenant_id — from platform scope. `audit_record` and
-- `provider_cost_entry` keep the original, narrower shape: neither is a
-- lookup-before-you-know-the-key structure the way a session token is, and
-- neither is written from a path that must reach another tenant's row.
ALTER POLICY session_isolation ON session
  USING (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR current_setting('vyra.scope', true) = 'platform'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid
    OR current_setting('vyra.scope', true) = 'platform'
  );

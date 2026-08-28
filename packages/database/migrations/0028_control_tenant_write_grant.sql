-- 0028 — INSERT/UPDATE grant on `tenant` (P15 gap closure).
--
-- `api-contracts.md` §5: `POST /control/tenants` (SUPER_ADMIN) and `PATCH
-- /control/tenants/{id}/status` (ADMIN) were contracted from P1 onward, but
-- migration 0002 granted `vyra_app` only SELECT on `tenant` — no epic before
-- P15 needed to write it. The table and its columns (id, name, slug,
-- status, created_at, updated_at) are unchanged; this migration closes the
-- grant gap so the already-contracted write routes have a role to run under.

GRANT INSERT, UPDATE ON tenant TO vyra_app;

-- 0001 — roles, extensions and default privileges.
--
-- database-schema.md §2: "A dedicated `vyra_migrator` role owns DDL; `vyra_app`
-- holds only DML grants." The application role is deliberately NOT the table
-- owner and has no BYPASSRLS, so FORCE ROW LEVEL SECURITY actually constrains
-- it (P2.02 AC-1, P2.05).
--
-- Roles are created without a password here: credentials are environment
-- specific and come from Secrets Manager (ADR-0022, P4.11). Never put a
-- password in a migration.

-- ADR-0007 — PostgreSQL with pgvector.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS citext;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyra_migrator') THEN
    CREATE ROLE vyra_migrator NOLOGIN NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyra_app') THEN
    -- NOBYPASSRLS is the whole point: RLS must apply to the application.
    CREATE ROLE vyra_app NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

-- vyra_app may use the schema but owns nothing in it.
GRANT USAGE ON SCHEMA public TO vyra_app;

-- vyra_app gets DML only, never DDL, on everything vyra_migrator creates.
ALTER DEFAULT PRIVILEGES FOR ROLE vyra_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyra_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vyra_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO vyra_app;

-- Explicitly withhold schema-modification rights from the application role.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM vyra_app;

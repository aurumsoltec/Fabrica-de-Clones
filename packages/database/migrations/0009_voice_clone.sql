-- 0009 — voice_clone (P5.05).
--
-- database-schema.md §3.2, workflows-state-machines.md §4. `verification_state`
-- is the FF-12 field: it must only ever be written by the provider adapter's
-- state mapper (apps/api/src/modules/voice-identity/infrastructure), never by
-- a use case — I-VC1, FR-ID06.

CREATE TYPE voice_clone_status AS ENUM (
  'draft', 'awaiting_verification', 'training', 'ready', 'suspended', 'revoked', 'failed'
);
CREATE TYPE voice_clone_kind AS ENUM ('INSTANT', 'PROFESSIONAL');
-- `not_required` — IVC has no verification step (provider-architecture.md §4).
-- `pending`/`verified`/`failed` — PVC's provider-side owner verification.
CREATE TYPE voice_verification_state AS ENUM ('not_required', 'pending', 'verified', 'failed');

CREATE TABLE voice_clone (
  id                           uuid PRIMARY KEY,
  tenant_id                    uuid NOT NULL REFERENCES tenant(id),
  provider_ref                 jsonb,
  kind                         voice_clone_kind NOT NULL,
  status                       voice_clone_status NOT NULL DEFAULT 'draft',
  consent_id                   uuid NOT NULL REFERENCES consent(id),
  verification_state           voice_verification_state NOT NULL DEFAULT 'not_required',
  revocation_propagation_state revocation_propagation_status,
  revocation_attempts          integer NOT NULL DEFAULT 0,
  revocation_last_error        text,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now(),
  -- I-VC1 — PROFESSIONAL may reach `ready` only once verified. INSTANT has no
  -- verification step, so `not_required` is the only state it ever carries.
  CONSTRAINT voice_clone_professional_ready_requires_verification CHECK (
    NOT (kind = 'PROFESSIONAL' AND status = 'ready' AND verification_state IS DISTINCT FROM 'verified')
  ),
  CONSTRAINT voice_clone_instant_never_gated_on_verification CHECK (
    NOT (kind = 'INSTANT' AND verification_state IN ('pending', 'verified', 'failed'))
  )
);

CREATE INDEX voice_clone_tenant_idx ON voice_clone (tenant_id);
CREATE INDEX voice_clone_consent_idx ON voice_clone (consent_id);

ALTER TABLE voice_clone ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice_clone FORCE ROW LEVEL SECURITY;

CREATE POLICY voice_clone_tenant_isolation ON voice_clone
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON voice_clone TO vyra_app;

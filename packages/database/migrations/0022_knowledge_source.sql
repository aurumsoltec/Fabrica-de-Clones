-- 0022 — knowledge_source (P9.01).
--
-- database-schema.md §3.3. Client-owned: migrations.md §2 requires tenant_id,
-- ENABLE + FORCE RLS, the isolation policy, the composite index and the
-- grants together with the table.
--
-- content_hash is nullable: the API registration step never receives bytes
-- (uploads go direct-to-S3, api-contracts.md §3.6); the ingestion worker
-- computes it after streaming the object and fills it in (I-KN2).

CREATE TYPE knowledge_source_kind AS ENUM (
  'document', 'pdf', 'presentation', 'faq', 'methodology', 'offer', 'link',
  'text', 'audio', 'prior_content', 'institutional_knowledge'
);

CREATE TYPE knowledge_source_status AS ENUM (
  'received', 'parsing', 'chunking', 'embedding', 'ready', 'failed', 'superseded'
);

CREATE TYPE knowledge_source_origin AS ENUM ('upload', 'link');

CREATE TYPE knowledge_failure_reason AS ENUM (
  'unsupported_kind', 'oversized_upload', 'mime_mismatch', 'decompression_bomb',
  'malformed_input', 'pdf_no_text_layer', 'transcription_unavailable',
  'egress_denied_scheme', 'egress_denied_network', 'egress_denied_redirect',
  'egress_fetch_timeout', 'egress_response_too_large',
  'embedding_dimension_mismatch', 'embedding_provider_unavailable',
  'tenant_source_limit_exceeded', 'tenant_storage_limit_exceeded'
);

CREATE TABLE knowledge_source (
  id                    uuid PRIMARY KEY,
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  kind                  knowledge_source_kind NOT NULL,
  origin                knowledge_source_origin NOT NULL,
  status                knowledge_source_status NOT NULL DEFAULT 'received',
  version               integer NOT NULL DEFAULT 1,
  content_hash          text,
  declared_content_type text NOT NULL,
  declared_byte_size    bigint NOT NULL,
  actual_byte_size      bigint,
  source_uri            text NOT NULL,
  uploaded_by           uuid NOT NULL,
  superseded_by         uuid REFERENCES knowledge_source(id),
  failure_reason        knowledge_failure_reason,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- migrations.md §2.4 — (tenant_id, hot column) composite indexes.
CREATE INDEX knowledge_source_tenant_status_idx ON knowledge_source (tenant_id, status);
CREATE INDEX knowledge_source_tenant_created_idx ON knowledge_source (tenant_id, created_at);

-- database-schema.md §3.3 / I-KN2: at most one *active* (non-superseded) row
-- per (tenant, content_hash). A partial unique index, not a table constraint,
-- because the uniqueness only applies while superseded_by IS NULL; a NULL
-- content_hash (not yet computed by the ingestion worker) is never
-- constrained — Postgres treats every NULL as distinct regardless.
CREATE UNIQUE INDEX knowledge_source_tenant_hash_active_idx
  ON knowledge_source (tenant_id, content_hash)
  WHERE superseded_by IS NULL;

ALTER TABLE knowledge_source ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_source FORCE ROW LEVEL SECURITY;

CREATE POLICY knowledge_source_tenant_isolation ON knowledge_source
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON knowledge_source TO vyra_app;

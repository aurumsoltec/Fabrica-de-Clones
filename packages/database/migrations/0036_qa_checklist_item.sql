-- 0036 — qa_checklist_item (P22.06 AC-3, ADR-0037 additive minimal
-- extension): tenant-configurable, generic QA checklist criteria. No seed
-- rows — item content is a tenant/admin configuration concern, never a
-- hardcoded catalog.

CREATE TABLE qa_checklist_item (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  label       text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX qa_checklist_item_tenant_idx ON qa_checklist_item (tenant_id, sort_order);

ALTER TABLE qa_checklist_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_checklist_item FORCE ROW LEVEL SECURITY;

CREATE POLICY qa_checklist_item_tenant_isolation ON qa_checklist_item
  USING      (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('vyra.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON qa_checklist_item TO vyra_app;

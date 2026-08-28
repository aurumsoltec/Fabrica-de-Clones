import type { TenantTransaction } from '@vyra/database';
import type { DataRegionSection } from './types';

/**
 * Data-region source gatherers for the context builder — `intelligence-
 * engine.md` §4's list: "ContentRequest + ClientProfile +
 * DigitalIdentity(active versions) + BrandRules + KnowledgeRetrieval +
 * PreviousContent + Campaign + Channel + Objective".
 *
 * Every function here returns a labeled `DataRegionSection` — untrusted data,
 * never instruction text (P10.01 AC-2, AC-3). `ClientProfile` and `Campaign`
 * are not modeled by any epic through P9 (campaign is P13's own forward
 * reference — `content_request.campaign_id` carries no FK yet, per
 * `schema/content.ts`) and are omitted rather than guessed at (ASM-P4-01's
 * discipline mirrored here).
 */

export interface ContentRequestSummary {
  objective: string;
  channel: string;
  subject: string | null;
  guidance: string | null;
  format: string | null;
  references: string[];
}

export async function loadContentRequestSection(
  tx: TenantTransaction,
  requestId: string,
): Promise<{ section: DataRegionSection; summary: ContentRequestSummary }> {
  const result = await tx.client.query<{
    objective: string; channel: string; subject: string | null;
    guidance: string | null; format: string | null; references: string[];
  }>(
    `SELECT objective, channel, subject, guidance, format, "references"
       FROM content_request WHERE tenant_id = $1 AND id = $2`,
    [tx.tenantId, requestId],
  );
  const row = result.rows[0];
  if (!row) throw new Error(`content_request ${requestId} not found for tenant ${tx.tenantId}`);

  const summary: ContentRequestSummary = {
    objective: row.objective,
    channel: row.channel,
    subject: row.subject,
    guidance: row.guidance,
    format: row.format,
    references: row.references ?? [],
  };

  return {
    summary,
    section: {
      label: 'content_request',
      text: JSON.stringify(summary),
    },
  };
}

export interface IdentityVersionRef {
  element: string;
  versionId: string;
  versionNumber: number;
}

/**
 * `DigitalIdentity(active versions)` + `BrandRules` (§4). `brand` and
 * `behavioral` (P5.03 `IDENTITY_ELEMENTS`) *are* the brand/behavioural rules
 * P10.06 evaluates against; there is no separate rules table.
 */
export async function loadActiveIdentitySections(
  tx: TenantTransaction,
): Promise<{ sections: DataRegionSection[]; refs: IdentityVersionRef[] }> {
  const result = await tx.client.query<{
    id: string; element: string; version_number: number; payload: unknown;
  }>(
    `SELECT iv.id, iv.element, iv.version_number, iv.payload
       FROM identity_version iv
       JOIN digital_identity di ON di.id = iv.digital_identity_id AND di.tenant_id = iv.tenant_id
      WHERE iv.tenant_id = $1 AND iv.active_to IS NULL
      ORDER BY iv.element`,
    [tx.tenantId],
  );

  const sections: DataRegionSection[] = result.rows.map((row) => ({
    label: `identity:${row.element}`,
    text: JSON.stringify(row.payload),
  }));
  const refs: IdentityVersionRef[] = result.rows.map((row) => ({
    element: row.element,
    versionId: row.id,
    versionNumber: row.version_number,
  }));

  return { sections, refs };
}

/** `KnowledgeRetrieval` (§4) — the brand/behavioral subset used by P10.06 only. */
export function activeElementVersions(
  refs: IdentityVersionRef[],
  elements: readonly string[],
): Record<string, { versionId: string; versionNumber: number }> {
  const out: Record<string, { versionId: string; versionNumber: number }> = {};
  for (const ref of refs) {
    if (elements.includes(ref.element)) out[ref.element] = { versionId: ref.versionId, versionNumber: ref.versionNumber };
  }
  return out;
}

/** `PreviousContent` (§4) — the briefing a script generation task builds on. */
export async function loadBriefingSection(tx: TenantTransaction, briefingId: string): Promise<DataRegionSection> {
  const result = await tx.client.query<{ body: string }>(
    'SELECT body FROM briefing WHERE tenant_id = $1 AND id = $2',
    [tx.tenantId, briefingId],
  );
  const body = result.rows[0]?.body;
  if (body === undefined) throw new Error(`briefing ${briefingId} not found for tenant ${tx.tenantId}`);
  return { label: 'previous_content:briefing', text: body };
}

/** `PreviousContent` (§4) — the current script a review/caption/compliance task evaluates. */
export async function loadScriptSection(tx: TenantTransaction, scriptId: string): Promise<DataRegionSection> {
  const result = await tx.client.query<{ body: string }>(
    'SELECT body FROM script WHERE tenant_id = $1 AND id = $2',
    [tx.tenantId, scriptId],
  );
  const body = result.rows[0]?.body;
  if (body === undefined) throw new Error(`script ${scriptId} not found for tenant ${tx.tenantId}`);
  return { label: 'previous_content:script', text: body };
}

/** Best-effort prohibited-topic list from active consent — the output validator's prohibited-topics input (§6). */
export async function loadProhibitedTopics(tx: TenantTransaction): Promise<string[]> {
  const result = await tx.client.query<{ prohibited_uses: string[] }>(
    `SELECT prohibited_uses FROM consent
      WHERE tenant_id = $1 AND revoked_at IS NULL AND valid_from <= now()
        AND (valid_until IS NULL OR valid_until > now())`,
    [tx.tenantId],
  );
  const topics = new Set<string>();
  for (const row of result.rows) for (const topic of row.prohibited_uses ?? []) topics.add(topic);
  return [...topics];
}

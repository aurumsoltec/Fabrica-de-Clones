import type { TenantTransaction } from '@vyra/database';

/**
 * Prompt template versioning — `intelligence-engine.md` §5, FR-IN05 (P10.02).
 *
 * AC-1, AC-3 — `prompt_version` rows are immutable once created (migration
 * 0025's `prompt_version_no_update` trigger); "rolling back" a prompt means
 * inserting a new version whose body matches a prior one, never editing a row
 * in place. The "active" version for a task is therefore always the most
 * recently activated one whose `active_from` has passed.
 * AC-4 — `body` carries VYRA-authored instruction text only; nothing here
 * ever reads a model identifier out of this table (FF-09).
 */

export interface PromptVersionRow {
  id: string;
  templateId: string;
  version: number;
  body: string;
}

export class PromptVersionNotFoundError extends Error {
  constructor(task: string) {
    super(`no active prompt_version for task "${task}" — was migration 0025's seed applied?`);
    this.name = 'PromptVersionNotFoundError';
  }
}

interface PromptVersionDbRow {
  id: string;
  template_id: string;
  version: number;
  body: string;
}

/** AC-2 — the version every task resolves before it builds context. */
export async function findActivePromptVersion(tx: TenantTransaction, task: string): Promise<PromptVersionRow> {
  const result = await tx.client.query<PromptVersionDbRow>(
    `SELECT pv.id, pv.template_id, pv.version, pv.body
       FROM prompt_version pv
       JOIN prompt_template pt ON pt.id = pv.template_id
      WHERE pt.task = $1 AND pv.active_from <= now()
      ORDER BY pv.active_from DESC, pv.version DESC
      LIMIT 1`,
    [task],
  );
  const row = result.rows[0];
  if (!row) throw new PromptVersionNotFoundError(task);
  return { id: row.id, templateId: row.template_id, version: row.version, body: row.body };
}

/** AC-3 — a template change is a new row, never an edit; used to roll forward or roll back. */
export async function activateNewPromptVersion(
  tx: TenantTransaction,
  params: { id: string; task: string; body: string },
): Promise<PromptVersionRow> {
  const template = await tx.client.query<{ id: string }>('SELECT id FROM prompt_template WHERE task = $1', [
    params.task,
  ]);
  const templateId = template.rows[0]?.id;
  if (!templateId) throw new PromptVersionNotFoundError(params.task);

  const next = await tx.client.query<{ next_version: number }>(
    'SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM prompt_version WHERE template_id = $1',
    [templateId],
  );
  const version = next.rows[0]!.next_version;

  await tx.client.query('INSERT INTO prompt_version (id, template_id, version, body) VALUES ($1, $2, $3, $4)', [
    params.id, templateId, version, params.body,
  ]);

  return { id: params.id, templateId, version, body: params.body };
}

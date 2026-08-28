/**
 * FF-29 — "Publication is authorized and deduplicated" (static half).
 * fitness-functions.md FF-29 · threat-model.md T-17 · P13.12
 *
 * "asserts the partial unique index on (content_item_id, channel_id)."
 * Static half: the migration set declares
 * `CREATE UNIQUE INDEX ... ON scheduled_publication (content_item_id,
 * channel_id) WHERE status <> 'cancelled'`. The dynamic two-thirds (a real
 * double-publish yielding one external_post_id and one platform call; the
 * class 6 authorization matrix for schedule/publish) run as integration
 * tests (`apps/api/test/workflow/ff-29-publication-deduplicated.
 * integration.test.ts`), including asserting the index against the actually
 * migrated database (this static check only proves the migration file
 * declares it, not that a live database ever applied it).
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = 'packages/database/migrations';

const PARTIAL_UNIQUE_INDEX = /CREATE\s+UNIQUE\s+INDEX\s+\w+\s+ON\s+scheduled_publication\s*\(\s*content_item_id\s*,\s*channel_id\s*\)\s*WHERE\s+status\s*<>\s*'cancelled'/i;

export function checkPublicationDeduplicated(root) {
  const dir = join(root, MIGRATIONS_DIR);
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.sql'));
  } catch {
    return [{ rule: 'migrations-dir-not-found', file: MIGRATIONS_DIR, message: `${MIGRATIONS_DIR} not found.` }];
  }

  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8');
    if (PARTIAL_UNIQUE_INDEX.test(text)) return [];
  }

  return [{
    rule: 'partial-unique-index-not-declared',
    file: MIGRATIONS_DIR,
    message:
      'No migration declares the partial unique index on scheduled_publication(content_item_id, channel_id) ' +
      "WHERE status <> 'cancelled' — FF-29 / T-17 requires it to make a duplicate publication structurally impossible.",
  }];
}

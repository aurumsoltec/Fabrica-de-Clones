/**
 * P13.12 — verification gate: "FF-29 green" (static half only — the dynamic
 * two-thirds are apps/api/test/workflow/ff-29-publication-deduplicated.
 * integration.test.ts, which double-dispatches and asserts one
 * external_post_id / one platform call, plus the class 6 authorization
 * matrix for the schedule/publish routes).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkPublicationDeduplicated } from '../../scripts/fitness/lib/publication-deduplicated.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff29-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-29 is green on the real repository', () => {
  it("reports zero violations on this repo's clean tree", () => {
    expect(checkPublicationDeduplicated(REAL_ROOT)).toEqual([]);
  });
});

describe('a missing partial unique index turns FF-29 red', () => {
  it('flags a repo whose scheduled_publication has no such index', () => {
    const root = seedRepo({
      'packages/database/migrations/0020_scheduled_publication.sql': `
CREATE TABLE scheduled_publication (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_item_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  status text NOT NULL
);
CREATE INDEX scheduled_publication_due_idx ON scheduled_publication (scheduled_at) WHERE status = 'scheduled';
`,
    });
    const violations = checkPublicationDeduplicated(root);
    expect(violations.some((v) => v.rule === 'partial-unique-index-not-declared')).toBe(true);
  });

  it('flags a repo with no migrations directory', () => {
    const root = seedRepo({ 'README.md': 'no migrations here' });
    const violations = checkPublicationDeduplicated(root);
    expect(violations.some((v) => v.rule === 'migrations-dir-not-found')).toBe(true);
  });

  it('does not flag the sanctioned partial unique index', () => {
    const root = seedRepo({
      'packages/database/migrations/0020_scheduled_publication.sql': `
CREATE TABLE scheduled_publication (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_item_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  status text NOT NULL
);
CREATE UNIQUE INDEX scheduled_publication_live ON scheduled_publication (content_item_id, channel_id) WHERE status <> 'cancelled';
`,
    });
    expect(checkPublicationDeduplicated(root)).toEqual([]);
  });
});

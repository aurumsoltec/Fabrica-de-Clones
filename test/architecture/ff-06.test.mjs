/**
 * P8.11 — verification gate: "FF-06 green on the clean tree and red on a
 * seeded direct write."
 *
 * EX-P8-01: "GIVEN a repository writing content_item.state directly, WHEN CI
 * runs, THEN FF-06 fails naming the write." Every case below seeds a concrete
 * violation into a throwaway repository and asserts FF-06 turns red for that
 * specific reason — a check that has never been observed failing is not a
 * check (same discipline as ff-04.test.mjs, ff-07.test.mjs).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import {
  checkContentItemWriteAuthority,
  SANCTIONED_WRITER,
} from '../../scripts/fitness/lib/content-item-write-authority.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff06-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-06 is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkContentItemWriteAuthority(REAL_ROOT)).toEqual([]);
  });
});

describe('EX-P8-01 — a seeded direct write to content_item.state turns FF-06 red', () => {
  it('a raw SQL UPDATE from an unrelated repository is caught', () => {
    const root = seedRepo({
      'apps/api/src/modules/content/infrastructure/rogue-repository.ts': `
export class RogueRepository {
  async shortcut(client, tenantId, id, state) {
    await client.query(
      \`UPDATE content_item SET state = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2\`,
      [tenantId, id, state],
    );
  }
}
`,
    });
    const violations = checkContentItemWriteAuthority(root);
    expect(violations.map((v) => v.rule)).toContain('raw-sql-content-item-state-write');
    const hit = violations.find((v) => v.rule === 'raw-sql-content-item-state-write');
    expect(hit.file).toContain('rogue-repository.ts');
    expect(hit.message).toContain(SANCTIONED_WRITER);
  });

  it('a Drizzle .update(contentItem).set({ state }) from a controller is caught', () => {
    const root = seedRepo({
      'apps/api/src/modules/content/infrastructure/shortcut.controller.ts': `
import { contentItem } from '@vyra/database/schema';
export async function forceReady(db, tenantId, id) {
  await db.update(contentItem).set({ state: 'READY', updatedAt: new Date() }).where(eq(contentItem.id, id));
}
`,
    });
    const violations = checkContentItemWriteAuthority(root);
    expect(violations.map((v) => v.rule)).toContain('drizzle-content-item-state-write');
  });

  it('a multi-line UPDATE with the SET clause on later lines is still caught', () => {
    const root = seedRepo({
      'packages/database/src/rogue-ops.ts': `
export async function forceBlock(client, tenantId, id) {
  await client.query(
    \`UPDATE content_item
       SET
         state = 'BLOCKED',
         blocked_reason_code = 'consent_revoked'
       WHERE tenant_id = $1 AND id = $2\`,
    [tenantId, id],
  );
}
`,
    });
    const violations = checkContentItemWriteAuthority(root);
    expect(violations.map((v) => v.rule)).toContain('raw-sql-content-item-state-write');
  });

  it('the sanctioned writer itself is never flagged', () => {
    const root = seedRepo({
      [SANCTIONED_WRITER]: `
export class PgContentItemRepository {
  async applyTransition(tenantId, id, patch) {
    await this.client.query(
      \`UPDATE content_item SET state = $3 WHERE tenant_id = $1 AND id = $2\`,
      [tenantId, id, patch.state],
    );
  }
}
`,
    });
    expect(checkContentItemWriteAuthority(root)).toEqual([]);
  });

  it('an UPDATE of a different table (e.g. generation_attempt) is not flagged', () => {
    const root = seedRepo({
      'apps/api/src/modules/workflow/infrastructure/generation-repository.ts': `
export async function markSubmitted(client, tenantId, id) {
  await client.query(
    \`UPDATE generation_attempt SET status = 'submitted' WHERE tenant_id = $1 AND id = $2\`,
    [tenantId, id],
  );
}
`,
    });
    expect(checkContentItemWriteAuthority(root)).toEqual([]);
  });

  it('a read (SELECT) of content_item.state is not flagged', () => {
    const root = seedRepo({
      'apps/api/src/modules/content/infrastructure/read.ts': `
export async function readState(client, tenantId, id) {
  const result = await client.query(
    \`SELECT state FROM content_item WHERE tenant_id = $1 AND id = $2\`,
    [tenantId, id],
  );
  return result.rows[0]?.state;
}
`,
    });
    expect(checkContentItemWriteAuthority(root)).toEqual([]);
  });

  it('a comment or string mentioning the write pattern in prose is not flagged unless it is real code', () => {
    const root = seedRepo({
      'apps/api/src/modules/workflow/domain/ports.ts': `
/**
 * The sanctioned write to content_item.state lives in the infrastructure
 * layer's applyTransition — never here in domain/.
 */
export interface ContentItemRepository {
  applyTransition(tenantId: string, id: string, patch: unknown): Promise<unknown>;
}
`,
    });
    expect(checkContentItemWriteAuthority(root)).toEqual([]);
  });
});

describe('the "FF-06: test fixture" marker', () => {
  it('exempts a marked direct write inside a test/ file', () => {
    const root = seedRepo({
      'apps/api/test/workflow/precondition.class5.integration.test.ts': `
it('precondition violation', async () => {
  // FF-06: test fixture — bypass the engine to isolate the precondition from the state guard.
  await admin.query(\`UPDATE content_item SET state = 'RENDERING' WHERE id = $1\`, [item.id]);
});
`,
    });
    expect(checkContentItemWriteAuthority(root)).toEqual([]);
  });

  it('still flags an unmarked direct write inside a test/ file', () => {
    const root = seedRepo({
      'apps/api/test/workflow/sloppy.class5.integration.test.ts': `
it('precondition violation', async () => {
  await admin.query(\`UPDATE content_item SET state = 'RENDERING' WHERE id = $1\`, [item.id]);
});
`,
    });
    const violations = checkContentItemWriteAuthority(root);
    expect(violations.map((v) => v.rule)).toContain('raw-sql-content-item-state-write');
  });

  it('does not exempt a marked write outside a test/ path — the marker is not a general escape hatch', () => {
    const root = seedRepo({
      'apps/api/src/modules/content/infrastructure/rogue-repository.ts': `
export async function shortcut(client, tenantId, id) {
  // FF-06: test fixture — this is not actually a test file.
  await client.query(\`UPDATE content_item SET state = 'READY' WHERE tenant_id = $1 AND id = $2\`, [tenantId, id]);
}
`,
    });
    const violations = checkContentItemWriteAuthority(root);
    expect(violations.map((v) => v.rule)).toContain('raw-sql-content-item-state-write');
  });
});

/**
 * P13.11 — verification gate: "FF-10 green" (static half only — the dynamic
 * known-fixture-bytes assertion is
 * apps/api/test/social/ff-10-no-plaintext-token.integration.test.ts).
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkNoPlaintextToken } from '../../scripts/fitness/lib/no-plaintext-token.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff10-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-10 is green on the real repository', () => {
  it("reports zero violations on this repo's clean tree", () => {
    expect(checkNoPlaintextToken(REAL_ROOT)).toEqual([]);
  });
});

describe('a plaintext token column on social_connection turns FF-10 red', () => {
  it('catches access_token text', () => {
    const root = seedRepo({
      'packages/database/migrations/0026_campaign_and_social_connection.sql': `
CREATE TABLE social_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_token text NOT NULL,
  status social_connection_status NOT NULL
);
`,
    });
    const violations = checkNoPlaintextToken(root);
    expect(violations.some((v) => v.rule === 'plaintext-token-column')).toBe(true);
  });

  it('catches refresh_token character varying', () => {
    const root = seedRepo({
      'packages/database/migrations/0026_campaign_and_social_connection.sql': `
CREATE TABLE social_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  refresh_token character varying NOT NULL
);
`,
    });
    const violations = checkNoPlaintextToken(root);
    expect(violations.some((v) => v.rule === 'plaintext-token-column')).toBe(true);
  });

  it('does not flag the sanctioned *_ciphertext bytea shape', () => {
    const root = seedRepo({
      'packages/database/migrations/0026_campaign_and_social_connection.sql': `
CREATE TABLE social_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_token_ciphertext bytea NOT NULL,
  refresh_token_ciphertext bytea
);
`,
    });
    expect(checkNoPlaintextToken(root)).toEqual([]);
  });

  it('flags a repo with no social_connection table at all', () => {
    const root = seedRepo({
      'packages/database/migrations/0001_init.sql': `CREATE TABLE tenant (id uuid PRIMARY KEY);`,
    });
    const violations = checkNoPlaintextToken(root);
    expect(violations.some((v) => v.rule === 'table-not-found')).toBe(true);
  });
});

/**
 * FF-10 — "Every social token is encrypted at rest."
 * fitness-functions.md FF-10 · security-architecture.md §5, I-SP1 · P13.11
 *
 * "How: schema assertion that social_connection exposes only
 *  *_ciphertext bytea and has no access_token/refresh_token text column;
 *  integration test reads the raw row after connecting and asserts the
 *  bytes do not contain the known fixture token."
 *
 * The static half: parses every migration file's `CREATE TABLE
 * social_connection` (and any later `ALTER TABLE social_connection ADD
 * COLUMN`) for a forbidden plaintext-token-shaped column. The dynamic half
 * (the known-fixture-bytes assertion) is `apps/api/test/social/social-
 * connections.integration.test.ts`'s own FF-10 case.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const TABLE_NAME = 'social_connection';
const MIGRATIONS_DIR = 'packages/database/migrations';

/** A column named like a plaintext token, of a text-ish type. */
const PLAINTEXT_TOKEN_COLUMN = /\b(access_token|refresh_token|token)\s+(text|varchar|character varying)\b/i;
/** The only sanctioned shape for a token column. */
const CIPHERTEXT_COLUMN = /\b(access_token|refresh_token)_ciphertext\s+bytea\b/i;

export function checkNoPlaintextToken(root) {
  const violations = [];
  const dir = join(root, MIGRATIONS_DIR);
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  } catch {
    return [{ rule: 'migrations-dir-not-found', file: MIGRATIONS_DIR, message: `${MIGRATIONS_DIR} not found.` }];
  }

  let sawTable = false;
  for (const file of files) {
    const relFile = join(MIGRATIONS_DIR, file);
    const text = readFileSync(join(dir, file), 'utf8');
    if (!text.includes(TABLE_NAME)) continue;
    sawTable = true;

    for (const match of text.matchAll(new RegExp(PLAINTEXT_TOKEN_COLUMN, 'gi'))) {
      // A ciphertext column's own name embeds "token" too (access_token_ciphertext);
      // only flag when the *word after the token name* is a plain text type, i.e.
      // the match did not also satisfy CIPHERTEXT_COLUMN at the same position.
      const context = text.slice(Math.max(0, match.index - 20), match.index + match[0].length + 20);
      if (CIPHERTEXT_COLUMN.test(context)) continue;
      const line = text.slice(0, match.index).split('\n').length;
      violations.push({
        rule: 'plaintext-token-column',
        file: relFile,
        line,
        message:
          `${relFile}:${line} declares a plaintext-token-shaped column ("${match[0].trim()}") on ${TABLE_NAME} — ` +
          `FF-10 / I-SP1 permits only *_ciphertext bytea columns.`,
      });
    }
  }

  if (!sawTable) {
    violations.push({
      rule: 'table-not-found',
      file: MIGRATIONS_DIR,
      message: `No migration declares "${TABLE_NAME}" — FF-10 cannot verify a table that does not exist.`,
    });
  }

  return violations;
}

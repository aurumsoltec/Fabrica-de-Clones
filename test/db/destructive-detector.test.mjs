/**
 * P2.02 AC-3 / EX-P2-04 — "GIVEN a migration that drops a column, WHEN the
 * detector runs, THEN the migration is blocked pending explicit approval."
 *
 * Unit-level: the detector is pure text analysis, so it is proven here against
 * every rule in `migrations.md` §3 rather than only against whatever migrations
 * happen to exist today.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  analyzeMigrationSql,
  blockingFindings,
  DESTRUCTIVE_RULES,
  EXPAND_CONTRACT_STEPS,
} from '../../scripts/db/destructive-change-detector.mjs';

const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, 'packages', 'database', 'migrations');

describe('the detector blocks destructive changes (migrations.md §3)', () => {
  it.each([
    ['DROP TABLE', 'DROP TABLE tenant;', 'drop-table'],
    ['DROP COLUMN', 'ALTER TABLE tenant DROP COLUMN slug;', 'drop-column'],
    ['DROP CONSTRAINT', 'ALTER TABLE tenant DROP CONSTRAINT tenant_slug_key;', 'drop-constraint'],
    ['DROP INDEX', 'DROP INDEX tenant_slug_idx;', 'drop-schema'],
    ['ALTER TYPE', 'ALTER TABLE tenant ALTER COLUMN name TYPE varchar(10);', 'alter-type'],
    ['SET NOT NULL', 'ALTER TABLE tenant ALTER COLUMN slug SET NOT NULL;', 'set-not-null-without-default'],
    ['TRUNCATE', 'TRUNCATE audit_record;', 'truncate'],
  ])('blocks %s', (_label, sql, ruleId) => {
    const blocked = blockingFindings(sql);
    expect(blocked.map((f) => f.rule)).toContain(ruleId);
  });

  it('EX-P2-04: a column drop is blocked pending explicit approval', () => {
    const blocked = blockingFindings('ALTER TABLE tenant DROP COLUMN slug;');
    expect(blocked).toHaveLength(1);
    expect(blocked[0].message).toContain('destructive');
    expect(blocked[0].doc).toBe('migrations.md §3');
  });

  it('unblocks the same statement when the expand/contract step is named', () => {
    const annotated = `-- vyra:expand-contract step=contract\nALTER TABLE tenant DROP COLUMN slug;`;
    expect(blockingFindings(annotated)).toEqual([]);
    // Still reported, just not blocking: the change is visible in review.
    expect(analyzeMigrationSql(annotated)).toHaveLength(1);
    expect(analyzeMigrationSql(annotated)[0].annotated).toBe(true);
  });

  it('rejects an annotation naming a step that does not exist', () => {
    const bogus = `-- vyra:expand-contract step=whenever\nDROP TABLE tenant;`;
    expect(blockingFindings(bogus)).toHaveLength(1);
  });

  it('declares exactly the five expand/contract steps of §3', () => {
    expect(EXPAND_CONTRACT_STEPS).toEqual(['expand', 'backfill', 'dual', 'verify', 'contract']);
  });

  it('SET NOT NULL with a default in the same statement is not destructive', () => {
    const safe = 'ALTER TABLE tenant ALTER COLUMN slug SET DEFAULT \'x\', ALTER COLUMN slug SET NOT NULL;';
    expect(blockingFindings(safe)).toEqual([]);
  });

  it('does not flag a commented-out destructive statement', () => {
    expect(blockingFindings('-- DROP TABLE tenant;\nSELECT 1;')).toEqual([]);
    expect(blockingFindings('/* DROP TABLE tenant; */\nSELECT 1;')).toEqual([]);
  });

  it('does not flag ordinary additive DDL', () => {
    const additive = `
      CREATE TABLE tenant (id uuid PRIMARY KEY, name text NOT NULL);
      ALTER TABLE tenant ADD COLUMN status text;
      CREATE INDEX tenant_status_idx ON tenant (status);
      GRANT SELECT ON tenant TO vyra_app;
    `;
    expect(blockingFindings(additive)).toEqual([]);
  });

  it('never echoes a whole migration into the report', () => {
    const long = `DROP TABLE tenant; -- ${'x'.repeat(500)}`;
    const finding = blockingFindings(long)[0];
    expect(finding.statement.length).toBeLessThanOrEqual(100);
  });

  it('every rule cites the document that mandates it (ASM-P2-01)', () => {
    for (const rule of DESTRUCTIVE_RULES) {
      expect(rule.doc).toMatch(/^migrations\.md §\d/);
      expect(rule.id).toBeTruthy();
    }
  });
});

describe('the committed migrations are themselves clean', () => {
  it('no committed migration contains an unannotated destructive change', () => {
    const offenders = [];
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
      const findings = blockingFindings(readFileSync(join(MIGRATIONS, file), 'utf8'));
      for (const f of findings) offenders.push(`${file}: ${f.rule} — ${f.message}`);
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('every migration filename is a zero-padded ordinal (deterministic order)', () => {
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
      expect(file, `${file} must match NNNN_snake_case.sql`).toMatch(/^\d{4}_[a-z0-9_]+\.sql$/);
    }
  });

  it('no migration hard-codes a password (ADR-0022)', () => {
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
      const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
      expect(sql, `${file} sets a role password`).not.toMatch(/\bPASSWORD\s+'/i);
    }
  });
});

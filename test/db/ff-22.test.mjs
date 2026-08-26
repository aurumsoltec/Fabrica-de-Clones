/**
 * P2.09 verification gate — "FF-22 green on the clean tree and red on the
 * seeded violation."
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import {
  analyzeSqlSafety,
  isAllowlisted,
  RAW_SQL_ALLOWLIST,
  SQL_SINKS,
} from '../../scripts/fitness/lib/sql-safety.mjs';

const ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seed(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff22-'));
  temporary.push(root);
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-22 is green on the real repository', () => {
  it('finds no string-built SQL', () => {
    const violations = analyzeSqlSafety(ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('AC-1 — interpolation into a SQL execution path fails', () => {
  it.each(SQL_SINKS)('rejects an interpolated template passed to %s()', (sink) => {
    const root = seed({
      'packages/database/src/repo.ts': `const id = 'x';\nawait ${sink}(\`SELECT * FROM t WHERE id = '\${id}'\`);\n`,
    });
    const rules = analyzeSqlSafety(root).map((v) => v.rule);
    expect(rules).toContain('interpolated-sql');
  });

  it('rejects a multi-line interpolated template', () => {
    const root = seed({
      'packages/database/src/repo.ts':
        'const id = 1;\nawait client.query(`\n  SELECT *\n  FROM t\n  WHERE id = ${id}\n`);\n',
    });
    expect(analyzeSqlSafety(root).map((v) => v.rule)).toContain('interpolated-sql');
  });

  it('rejects SQL built by string concatenation', () => {
    const root = seed({
      'packages/database/src/repo.ts': `const id = 'x';\nconst q = "SELECT * FROM t WHERE id = " + id;\n`,
    });
    expect(analyzeSqlSafety(root).map((v) => v.rule)).toContain('concatenated-sql');
  });

  it('names the file and line so the finding is actionable', () => {
    const root = seed({
      'packages/database/src/repo.ts': `const a = 1;\nawait client.query(\`SELECT \${a}\`);\n`,
    });
    const violation = analyzeSqlSafety(root)[0];
    expect(violation.file).toBe('packages/database/src/repo.ts');
    expect(violation.line).toBe(2);
  });
});

describe('AC-2 — parameterised and builder-based queries pass unchanged', () => {
  it('accepts a parameterised query', () => {
    const root = seed({
      'packages/database/src/repo.ts': `await client.query('SELECT * FROM t WHERE id = $1', [id]);\n`,
    });
    expect(analyzeSqlSafety(root)).toEqual([]);
  });

  it('accepts set_config for the tenant GUC — the parameterisable SET LOCAL', () => {
    const root = seed({
      'packages/database/src/repo.ts': `await client.query('SELECT set_config($1, $2, true)', ['vyra.tenant_id', id]);\n`,
    });
    expect(analyzeSqlSafety(root)).toEqual([]);
  });

  it("accepts Drizzle's sql tagged template, which parameterises its interpolations", () => {
    const root = seed({
      'packages/database/src/repo.ts': `const rows = await db.select().from(t).where(eq(t.id, id));\nconst x = sql\`SELECT \${id}\`;\n`,
    });
    expect(analyzeSqlSafety(root)).toEqual([]);
  });

  it('ignores a commented-out example', () => {
    const root = seed({
      'packages/database/src/repo.ts': `// await client.query(\`SELECT \${id}\`);\n/* await db.execute(\`\${x}\`); */\n`,
    });
    expect(analyzeSqlSafety(root)).toEqual([]);
  });
});

describe('AC-3 — the raw-SQL escape hatch is explicit and reviewed', () => {
  it('allowlists exactly packages/database/migrations, with a reason', () => {
    expect(RAW_SQL_ALLOWLIST).toHaveLength(1);
    expect(RAW_SQL_ALLOWLIST[0].path).toBe('packages/database/migrations');
    expect(RAW_SQL_ALLOWLIST[0].reason).toMatch(/FF-22/);
  });

  it('permits raw SQL inside the allowlisted path', () => {
    const root = seed({
      'packages/database/migrations/0001_x.sql.ts': `sql.raw(\`DROP TABLE \${name}\`);\n`,
    });
    expect(analyzeSqlSafety(root, ['packages'])).toEqual([]);
    expect(isAllowlisted('packages/database/migrations/0001_x.sql.ts')).toBe(true);
  });

  it('rejects sql.raw outside the allowlist', () => {
    const root = seed({
      'packages/database/src/repo.ts': `sql.raw('SELECT 1');\n`,
    });
    expect(analyzeSqlSafety(root).map((v) => v.rule)).toContain('raw-sql-outside-allowlist');
  });

  it('the allowlist cannot silently grow to cover application code', () => {
    for (const entry of RAW_SQL_ALLOWLIST) {
      expect(entry.path.startsWith('packages/database/migrations')).toBe(true);
      expect(isAllowlisted('apps/api/src/modules/content/repo.ts')).toBe(false);
      expect(isAllowlisted('packages/database/src/repo.ts')).toBe(false);
    }
  });
});

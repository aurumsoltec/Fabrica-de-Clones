/**
 * P9.05 / P9.10 verification gate — "FF-05 ... green on the clean tree and
 * red on seeded violations."
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { analyzeVectorTenancy } from '../../scripts/fitness/lib/vector-tenancy.mjs';

const ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seed(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff05-'));
  temporary.push(root);
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-05 is green on the real repository', () => {
  it('finds no vector query without a tenant_id predicate', () => {
    const violations = analyzeVectorTenancy(ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('EX-P9-01 — a vector query missing the tenancy filter fails naming the query', () => {
  it('flags a <=> query with no tenant_id anywhere in the statement', () => {
    const root = seed({
      'packages/database/src/knowledge/retrieval.ts':
        "await tx.client.query(`SELECT id, text FROM knowledge_chunk ORDER BY embedding <=> $1 LIMIT $2`, [v, n]);\n",
    });
    const violations = analyzeVectorTenancy(root);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('vector-query-missing-tenant-filter');
    expect(violations[0].file).toBe('packages/database/src/knowledge/retrieval.ts');
  });

  it('passes once the same statement names tenant_id', () => {
    const root = seed({
      'packages/database/src/knowledge/retrieval.ts':
        "await tx.client.query(`SELECT id FROM knowledge_chunk WHERE tenant_id = $2 ORDER BY embedding <=> $1 LIMIT $3`, [v, t, n]);\n",
    });
    expect(analyzeVectorTenancy(root)).toEqual([]);
  });

  it('does not flag a query with no vector operator at all', () => {
    const root = seed({
      'packages/database/src/knowledge/knowledge-source.ts':
        "await tx.client.query(`SELECT id FROM knowledge_source WHERE id = $1`, [id]);\n",
    });
    expect(analyzeVectorTenancy(root)).toEqual([]);
  });

  it('ignores a commented-out example', () => {
    const root = seed({
      'packages/database/src/knowledge/retrieval.ts':
        '// `SELECT * FROM knowledge_chunk ORDER BY embedding <=> $1`\n',
    });
    expect(analyzeVectorTenancy(root)).toEqual([]);
  });
});

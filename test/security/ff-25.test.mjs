/**
 * P9.06 / P9.10 verification gate — "FF-25 ... green on the clean tree and
 * red on seeded violations."
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { analyzeEgressIsolation, EGRESS_GUARD_PATH } from '../../scripts/fitness/lib/egress-isolation.mjs';

const ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seed(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff25-'));
  temporary.push(root);
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-25 is green on the real repository', () => {
  it('finds no raw outbound fetch outside the egress guard', () => {
    const violations = analyzeEgressIsolation(ROOT);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('EX-P9-02-adjacent — a bypass path is caught, not only the first path written', () => {
  it.each([
    ['fetch(', "fetch('https://tenant-link.example/doc')"],
    ['axios', "axios.get('https://tenant-link.example/doc')"],
    ['http.request', "http.request({ host: 'tenant-link.example' })"],
    ['got(', "got('https://tenant-link.example/doc')"],
  ])('flags a new ingestion path using %s directly', (_label, call) => {
    const root = seed({
      'apps/worker-ai/src/knowledge/parsing/new-link-shortcut.ts': `export async function fetchLink() {\n  return ${call};\n}\n`,
    });
    const violations = analyzeEgressIsolation(root);
    expect(violations.map((v) => v.rule)).toContain('raw-fetch-outside-egress-guard');
  });

  it('does not flag the egress guard implementation itself', () => {
    const root = seed({
      [EGRESS_GUARD_PATH]: `export function guardedFetch() { return http.request({}); }\n`,
    });
    expect(analyzeEgressIsolation(root)).toEqual([]);
  });

  it('ignores a commented-out example', () => {
    const root = seed({
      'apps/worker-ai/src/knowledge/parsing/commented.ts': `// return fetch('https://example.test');\n`,
    });
    expect(analyzeEgressIsolation(root)).toEqual([]);
  });
});

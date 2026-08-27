/**
 * P4.07 (FF-02, FF-03) and P4.08 (FF-13) — seeded violations.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import {
  VENDOR_TERMS,
  analyzeProviderIsolation,
  providerSdkPackages,
} from '../../../scripts/fitness/lib/provider-isolation.mjs';

const ROOT = process.cwd();
const temporary = [];
afterEach(() => { while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true }); });

function seed(files, manifestDeps = {}) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff02-'));
  temporary.push(root);
  mkdirSync(join(root, 'packages/providers'), { recursive: true });
  writeFileSync(
    join(root, 'packages/providers/package.json'),
    JSON.stringify({ name: '@vyra/providers', dependencies: { '@vyra/contracts': 'workspace:*', zod: '3', ...manifestDeps } }),
  );
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('the real repository is clean', () => {
  it('no FF-02/FF-03/FF-13 violation', () => {
    const v = analyzeProviderIsolation(ROOT);
    expect(v, JSON.stringify(v, null, 2)).toEqual([]);
  });
});

describe('AC-3 — SDK names come from the dependency manifest, not a hand-list', () => {
  it('reads packages/providers dependencies', () => {
    const root = seed({}, { heygen: '1.0.0', '@elevenlabs/sdk': '2.0.0' });
    expect(providerSdkPackages(root).sort()).toEqual(['@elevenlabs/sdk', 'heygen']);
  });

  it('excludes workspace packages and neutral utilities', () => {
    expect(providerSdkPackages(ROOT)).toEqual([]);
  });

  it('a newly added SDK is picked up with no code change', () => {
    const root = seed({}, { 'brand-new-vendor-sdk': '1.0.0' });
    expect(providerSdkPackages(root)).toContain('brand-new-vendor-sdk');
  });
});

describe('AC-1 / EX — FF-02: a domain or application file importing an SDK fails', () => {
  it('fails for a domain file, naming the file', () => {
    const root = seed(
      { 'apps/api/src/modules/render/domain/job.ts': `import x from 'heygen';\nexport const a = x;\n` },
      { heygen: '1.0.0' },
    );
    const found = analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-02-sdk-import');
    expect(found).toHaveLength(1);
    expect(found[0].file).toBe('apps/api/src/modules/render/domain/job.ts');
  });

  it('fails for an application file too', () => {
    const root = seed(
      { 'apps/api/src/modules/render/application/submit.ts': `import x from 'heygen';\n` },
      { heygen: '1.0.0' },
    );
    expect(analyzeProviderIsolation(root).map((v) => v.rule)).toContain('ff-02-sdk-import');
  });

  it('does NOT fail inside packages/providers — that is where adapters live', () => {
    const root = seed(
      { 'packages/providers/src/adapters/heygen.ts': `import x from 'heygen';\n` },
      { heygen: '1.0.0' },
    );
    expect(analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-02-sdk-import')).toEqual([]);
  });
});

describe('AC-2 — FF-03: a domain type referencing a vendor shape fails', () => {
  it.each(VENDOR_TERMS.slice(0, 6))('fails on "%s" in a domain file', (term) => {
    const root = seed({
      'apps/api/src/modules/render/domain/types.ts': `export interface T { field: ${term}Thing }\n`,
    });
    expect(analyzeProviderIsolation(root).map((v) => v.rule)).toContain('ff-03-vendor-reference');
  });

  it('does not police the application layer for vendor names', () => {
    const root = seed({
      'apps/api/src/modules/render/application/x.ts': `// maps HeyGen states\nexport const a = 1;\n`,
    });
    expect(analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-03-vendor-reference')).toEqual([]);
  });

  it('ignores a commented-out vendor mention in domain', () => {
    const root = seed({
      'apps/api/src/modules/render/domain/x.ts': `// HeyGen is behind a port\nexport const a = 1;\n`,
    });
    expect(analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-03-vendor-reference')).toEqual([]);
  });
});

describe('AC — FF-13: a provider limit as a literal fails', () => {
  it.each([
    ['maxConcurrency', 'const maxConcurrency = 8;'],
    ['requestTimeoutMs', 'const requestTimeoutMs = 30000;'],
    ['maxAttempts', 'const policy = { maxAttempts: 3 };'],
    ['failureThreshold', 'const b = { failureThreshold: 5 };'],
    ['pageSize', 'const pageSize = 50;'],
  ])('fails on hard-coded %s', (_label, source) => {
    const root = seed({ 'packages/providers/src/adapters/x.ts': source });
    const found = analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-13-hardcoded-limit');
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain('configuration per provider per environment');
  });

  it('permits the limits configuration module itself', () => {
    const root = seed({ 'packages/providers/src/limits.ts': 'const maxAttempts = 3;' });
    expect(analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-13-hardcoded-limit')).toEqual([]);
  });

  it('permits a limit resolved from configuration', () => {
    const root = seed({
      'packages/providers/src/adapters/x.ts': 'const maxAttempts = limits.retry.maxAttempts;',
    });
    expect(analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-13-hardcoded-limit')).toEqual([]);
  });

  it('does not police test files that exercise the schema', () => {
    const root = seed({ 'packages/providers/test/x.test.ts': 'const a = { maxAttempts: 3 };' });
    expect(analyzeProviderIsolation(root).filter((v) => v.rule === 'ff-13-hardcoded-limit')).toEqual([]);
  });
});

describe('AC-4 — both run in the fitness stage', () => {
  it('is registered in pnpm fitness', () => {
    const suite = readFileSync(join(ROOT, 'scripts/fitness/run-all.mjs'), 'utf8');
    expect(suite).toContain('FF-02/03/13');
    expect(suite).toContain('ff-02-03-13-provider-isolation.mjs');
  });
});

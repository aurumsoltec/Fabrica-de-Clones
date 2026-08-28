/**
 * P9.07 / P9.10 verification gate — "FF-26 ... green on the clean tree and
 * red on seeded violations."
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';
import { checkUploadValidationStructure } from '../../scripts/fitness/lib/upload-validation-structure.mjs';

const ROOT = process.cwd();
const REAL_KNOWLEDGE_DIR = join(ROOT, 'apps', 'worker-ai', 'src', 'knowledge');
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seed(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff26-'));
  temporary.push(root);
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
}

describe('FF-26 is green on the real repository', () => {
  it('every manifested upload route validates before parsing', () => {
    const violations = checkUploadValidationStructure(REAL_KNOWLEDGE_DIR);
    expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
  });
});

describe('EX-P9-03-adjacent — a bypass route is caught', () => {
  it('flags a route with no manifest at all', () => {
    const root = seed({});
    expect(checkUploadValidationStructure(root)[0].rule).toBe('no-manifest');
  });

  it('flags a route whose handler never calls validateUpload', () => {
    const root = seed({
      'upload-routes.manifest.ts': `export const UPLOAD_ROUTES = [{ name: 'shortcut', handlerFile: 'shortcut.ts' }];\n`,
      'shortcut.ts': `import { parseByKind } from './parsing';\nexport function run(bytes) { return parseByKind('text', 'text/plain', bytes); }\n`,
    });
    const violations = checkUploadValidationStructure(root);
    expect(violations.map((v) => v.rule)).toContain('missing-upload-validation');
  });

  it('flags a route that parses before validating', () => {
    const root = seed({
      'upload-routes.manifest.ts': `export const UPLOAD_ROUTES = [{ name: 'backwards', handlerFile: 'backwards.ts' }];\n`,
      'backwards.ts':
        `import { parseByKind } from './parsing';\nimport { validateUpload } from './security/upload-validation';\n` +
        `export function run(bytes) {\n  const parsed = parseByKind('text', 'text/plain', bytes);\n  validateUpload({ bytes });\n  return parsed;\n}\n`,
    });
    const violations = checkUploadValidationStructure(root);
    expect(violations.map((v) => v.rule)).toContain('validation-not-first');
  });

  it('a correctly-ordered route passes', () => {
    const root = seed({
      'upload-routes.manifest.ts': `export const UPLOAD_ROUTES = [{ name: 'ok', handlerFile: 'ok.ts' }];\n`,
      'ok.ts':
        `import { validateUpload } from './security/upload-validation';\nimport { parseByKind } from './parsing';\n` +
        `export function run(bytes) {\n  const v = validateUpload({ bytes });\n  return parseByKind('text', v.sniffedContentType, bytes);\n}\n`,
    });
    expect(checkUploadValidationStructure(root)).toEqual([]);
  });
});

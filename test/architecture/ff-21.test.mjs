/**
 * P11.09 — verification gate: "FF-21 green on the clean tree and red on a
 * seeded local write."
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkNoLocalMedia } from '../../scripts/fitness/lib/no-local-media.mjs';

const REAL_ROOT = process.cwd();
const temporary = [];

afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedRepo(sourceFiles) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff21-'));
  temporary.push(root);
  for (const [relPath, contents] of Object.entries(sourceFiles)) {
    const filePath = join(root, relPath);
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return root;
}

describe('FF-21 is green on the real repository', () => {
  it('reports zero violations on this repo\'s clean tree', () => {
    expect(checkNoLocalMedia(REAL_ROOT)).toEqual([]);
  });
});

describe('EX-P11-03 — a seeded local write turns FF-21 red', () => {
  it('catches a direct writeFileSync call', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/rogue-write.ts': `
import { writeFileSync } from 'node:fs';
export function save(bytes) { writeFileSync('/tmp/video.mp4', bytes); }
`,
    });
    const violations = checkNoLocalMedia(root);
    expect(violations.some((v) => v.rule === 'fs-module-imported')).toBe(true);
    expect(violations.some((v) => v.rule === 'fs-write-call')).toBe(true);
    expect(violations.every((v) => v.file.includes('rogue-write.ts'))).toBe(true);
  });

  it('catches a createWriteStream call even without a static import path', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/rogue-stream.ts': `
export async function save(fs, bytes) {
  const stream = fs.createWriteStream('/tmp/audio.mp3');
  stream.write(bytes);
}
`,
    });
    const violations = checkNoLocalMedia(root);
    expect(violations.some((v) => v.rule === 'fs-write-call')).toBe(true);
  });

  it('a fixture explicitly marked as such is exempted', () => {
    const root = seedRepo({
      'apps/worker-media/src/media/rogue-fixture.test.ts': `
// FF-21: test fixture — asserting the checker itself, not a real write path.
import { writeFileSync } from 'node:fs';
`,
    });
    expect(checkNoLocalMedia(root)).toEqual([]);
  });
});

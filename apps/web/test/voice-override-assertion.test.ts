/**
 * P22.09 AC-5 (EX-P22-24), FF-12 — a structural assertion, not a rendered-
 * DOM one: no source file under the Studio voice-identity screens may
 * contain an override/bypass/force-verify affordance. A seeded violation
 * (adding such a string) fails this test, which is the point — proving the
 * absence is enforced, not merely currently true by accident.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VOICE_DIR = join(ROOT, 'src/app/studio/identity/voices');

const FORBIDDEN_PATTERNS = [/bypass/i, /force[-_]?verify/i, /skip[-_]?verification/i, /override.*verif/i];

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('FF-12 — no voice-verification override mechanism', () => {
  it('no forbidden bypass pattern appears anywhere under studio/identity/voices', () => {
    for (const file of collectFiles(VOICE_DIR)) {
      const content = readFileSync(file, 'utf8');
      for (const pattern of FORBIDDEN_PATTERNS) {
        expect(pattern.test(content), `${file} matched ${pattern}`).toBe(false);
      }
    }
  });

  it('the only mutation on the voices page is verify-start (asks the provider, never asserts a result)', () => {
    const formSource = readFileSync(join(VOICE_DIR, 'voice-form.tsx'), 'utf8');
    const actionImports = [...formSource.matchAll(/from '\.\.\/\.\.\/\.\.\/actions\/studio-actions'/g)];
    expect(actionImports.length).toBeGreaterThan(0);
    expect(formSource).toContain('verifyStartVoiceCloneAction');
    expect(formSource).not.toMatch(/set.*verified|force.*ready|manual.*verif/i);
  });
});

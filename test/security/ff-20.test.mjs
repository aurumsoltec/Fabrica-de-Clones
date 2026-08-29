/**
 * P16.07 verification gate — FF-20 static half: no `console.*` outside
 * `packages/observability`, no logger call site passing a raw request body.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, it, expect, afterEach } from 'vitest';

import { checkRedactionGuard } from '../../scripts/fitness/lib/redaction-guard.mjs';

const temporary = [];
afterEach(() => {
  while (temporary.length) rmSync(temporary.pop(), { recursive: true, force: true });
});

function seedTree(files) {
  const root = mkdtempSync(join(tmpdir(), 'vyra-ff20-'));
  temporary.push(root);
  for (const [path, contents] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, contents);
  }
  return root;
}

describe('FF-20 — console.* banned outside packages/observability', () => {
  it('EX — a seeded console.log call in application code fails', () => {
    const root = seedTree({
      'apps/api/src/main.ts': `export function boot() { console.log('booting'); }\n`,
    });
    const violations = checkRedactionGuard(root);
    expect(violations.some((v) => v.rule === 'no-console-outside-observability')).toBe(true);
  });

  it('a console call inside packages/observability/src is exempt (the logger sink itself)', () => {
    const root = seedTree({
      'packages/observability/src/logger.ts': `export function sink(line: string) { process.stdout.write(line); }\n`,
    });
    const violations = checkRedactionGuard(root);
    expect(violations).toHaveLength(0);
  });

  it('clean application code with no console call passes', () => {
    const root = seedTree({
      'apps/api/src/main.ts': `import { createLogger } from '@vyra/observability';\nconst logger = createLogger({ service: 'api' });\nlogger.info('booting');\n`,
    });
    const violations = checkRedactionGuard(root);
    expect(violations).toHaveLength(0);
  });
});

describe('FF-20 — no logger call site passes a raw request body', () => {
  it('EX — logging req.body directly fails', () => {
    const root = seedTree({
      'apps/api/src/webhooks.ts': `function handle(req) { logger.info('received', req.body); }\n`,
    });
    const violations = checkRedactionGuard(root);
    expect(violations.some((v) => v.rule === 'no-raw-body-to-logger')).toBe(true);
  });

  it('logging a derived, named field is fine', () => {
    const root = seedTree({
      'apps/api/src/webhooks.ts': `function handle(req) { logger.info('received', { provider: req.body.provider }); }\n`,
    });
    // Accessing a named sub-field is not "the raw body" — only a bare
    // `req.body`/`req.rawBody` reference immediately inside a logger call.
    const violations = checkRedactionGuard(root);
    expect(violations.some((v) => v.rule === 'no-raw-body-to-logger')).toBe(false);
  });
});

describe('the real repository tree is green', () => {
  it('no violation anywhere under apps/ or packages/', () => {
    const violations = checkRedactionGuard(join(process.cwd()));
    expect(violations, JSON.stringify(violations, null, 2)).toHaveLength(0);
  });
});

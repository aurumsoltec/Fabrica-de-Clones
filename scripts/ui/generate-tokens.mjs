#!/usr/bin/env node
/**
 * Generates packages/ui/styles/tokens.css from the TypeScript token source.
 * `pnpm tokens:generate`
 */
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'packages', 'ui', 'styles', 'tokens.css');

const run = spawnSync(
  join(ROOT, 'node_modules', '.bin', 'tsx'),
  [join(ROOT, 'packages', 'ui', 'src', 'tokens', 'render.ts')],
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
);
if (run.status !== 0) {
  process.stderr.write(run.stderr || run.stdout);
  process.exit(1);
}
writeFileSync(OUT, run.stdout);
process.stdout.write(`wrote packages/ui/styles/tokens.css\n`);

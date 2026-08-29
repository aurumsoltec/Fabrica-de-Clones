#!/usr/bin/env node
/**
 * CI stage 10 CLI entry point — see scripts/deploy/lib/smoke.mjs for the
 * check registry. A red result here is what triggers automatic rollback
 * (P17.11 AC-5) via scripts/deploy/rollback.mjs.
 */
import { execFileSync } from 'node:child_process';
import { runSmoke } from './lib/smoke.mjs';

function run(cmd, args) {
  try {
    const stdout = execFileSync(cmd, args, { encoding: 'utf8' });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return { status: error.status ?? 1, stdout: error.stdout?.toString() ?? '', stderr: error.stderr?.toString() ?? String(error) };
  }
}

async function main() {
  const { ok, results } = await runSmoke({ fetchFn: fetch, run });

  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id} (${r.owner})${r.detail ? ` — ${r.detail}` : ''}`);
  }

  if (!ok) {
    console.error('FAIL  smoke — see failing check(s) above; the CI deploy job triggers rollback on this exit code');
    process.exit(1);
  }

  console.log('PASS  smoke');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

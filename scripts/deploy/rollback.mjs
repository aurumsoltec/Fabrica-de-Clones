#!/usr/bin/env node
/**
 * The rollback command (P17.08 AC-4, P17.11 AC-5): restore each service's
 * `previous` image from the deploy-state ledger — no rebuild, no re-pull of
 * anything but an image ECR already has. Invoked automatically by the CI
 * `smoke` stage on a red smoke (P17.11 AC-5), and available as a manual
 * command via the same SSM path the `deploy` stage uses.
 */
import { execFileSync } from 'node:child_process';
import { cutoverService } from './lib/cutover.mjs';
import { readState, writeState, recordRollback } from './lib/state.mjs';

const SERVICES = ['web', 'api', 'worker-ai', 'worker-media', 'worker-social'];
const COMPOSE_FILE = process.env.COMPOSE_FILE ?? 'docker/docker-compose.yml';
const STATE_PATH = process.env.DEPLOY_STATE_PATH ?? undefined;

function run(cmd, args) {
  try {
    const stdout = execFileSync(cmd, args, { encoding: 'utf8' });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return { status: error.status ?? 1, stdout: error.stdout?.toString() ?? '', stderr: error.stderr?.toString() ?? String(error) };
  }
}

async function main() {
  let state = readState(STATE_PATH);
  const results = [];

  for (const service of SERVICES) {
    const entry = state[service];
    if (!entry?.previous) {
      console.log(`SKIP  ${service} — no previous image recorded, nothing to roll back to`);
      continue;
    }

    console.log(`── rolling back ${service} -> ${entry.previous}`);
    const result = await cutoverService({ service, image: entry.previous, composeFile: COMPOSE_FILE, run });
    results.push({ service, ...result });

    if (!result.ok) {
      console.error(`FAIL  ${service}: ${result.reason} — rollback target image itself failed health, environment is now in a mixed state and needs operator attention`);
      writeState(state, STATE_PATH);
      process.exit(1);
    }

    state = recordRollback(state, service);
    console.log(`OK    ${service} -> ${entry.previous}`);
  }

  writeState(state, STATE_PATH);
  console.log(`PASS  rollback — ${results.length} service(s) restored to their previous image`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

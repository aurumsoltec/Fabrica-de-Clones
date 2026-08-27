#!/usr/bin/env node
/**
 * CI stage 9 — `deploy` (cicd.md §1, P17.11 AC-1). Runs on the target
 * environment's compute host (invoked there via SSM Run Command by the
 * GitHub Actions job — see .github/workflows/ci.yml's `deploy` job).
 *
 * Cuts each of the five architecture.md §2.1 processes over to `IMAGE_TAG`,
 * one at a time, stopping at the first failure without touching services
 * that already succeeded (they are healthy; there is no reason to disturb
 * them). A partial-deploy failure is reported as such — stage 10 (`smoke`)
 * is what decides whether to roll the whole environment back.
 */
import { execFileSync } from 'node:child_process';
import { cutoverService } from './lib/cutover.mjs';
import { readState, writeState, recordDeploy } from './lib/state.mjs';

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

function imageFor(service, registry, tag) {
  return `${registry}/vyra-${process.env.APP_ENV}-${service}:${tag}`;
}

async function main() {
  const appEnv = process.env.APP_ENV;
  const imageTag = process.env.IMAGE_TAG;
  const registry = process.env.ECR_REGISTRY;
  if (!appEnv || !imageTag || !registry) {
    console.error('APP_ENV, IMAGE_TAG and ECR_REGISTRY are required');
    process.exit(1);
  }

  let state = readState(STATE_PATH);
  const results = [];

  for (const service of SERVICES) {
    const image = imageFor(service, registry, imageTag);
    console.log(`── deploying ${service} -> ${image}`);
    const result = await cutoverService({ service, image, composeFile: COMPOSE_FILE, run });
    results.push(result);

    if (!result.ok) {
      console.error(`FAIL  ${service}: ${result.reason}${result.detail ? ` (${result.detail})` : ''}`);
      console.error(`Aborting deploy — ${results.filter((r) => r.ok).length}/${SERVICES.length} services already cut over and left running.`);
      writeState(state, STATE_PATH);
      process.exit(1);
    }

    state = recordDeploy(state, service, image);
    console.log(`OK    ${service} -> ${imageTag}`);
  }

  writeState(state, STATE_PATH);
  console.log(`PASS  deploy — all ${SERVICES.length} services running ${imageTag} in ${appEnv}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

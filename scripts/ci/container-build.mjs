#!/usr/bin/env node
/**
 * CI stage 7 — `container build` (cicd.md §1/§3, P17.09 AC-2/AC-3).
 *
 * Builds one image per architecture.md §2.1 process from the repository
 * root Dockerfile, tagged `<service>:<commit-sha>` — never a tag whose only
 * value is `latest` (AC-3). Pushes to this environment's ECR repository when
 * `ECR_REGISTRY` is configured (live AWS); otherwise builds and verifies
 * locally only, so this stage stays runnable without live AWS access.
 */
import { execFileSync } from 'node:child_process';

const PROCESSES = ['web', 'api', 'worker-ai', 'worker-media', 'worker-social'];

function run(cmd, args) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit' });
}

function main() {
  const appEnv = process.env.APP_ENV ?? 'development';
  const sha = process.env.IMAGE_TAG ?? process.env.COMMIT_SHA;
  const registry = process.env.ECR_REGISTRY;

  if (!sha || sha === 'unknown') {
    console.error('FAIL  container-build — IMAGE_TAG (or COMMIT_SHA) must be a real commit SHA, never absent (AC-2, cicd.md §3)');
    process.exit(1);
  }

  for (const service of PROCESSES) {
    const localTag = `vyra-${appEnv}-${service}:${sha}`;
    run('docker', ['build', '--build-arg', `APP=${service}`, '-t', localTag, '-f', 'Dockerfile', '.']);

    if (registry) {
      const remoteTag = `${registry}/vyra-${appEnv}-${service}:${sha}`;
      run('docker', ['tag', localTag, remoteTag]);
      run('docker', ['push', remoteTag]);
    } else {
      console.log(`NOTE  ${service}: ECR_REGISTRY not set — built locally as ${localTag}, not pushed (live-AWS gate)`);
    }
  }

  console.log(`PASS  container-build — ${PROCESSES.length} image(s) tagged ${sha}`);
}

main();

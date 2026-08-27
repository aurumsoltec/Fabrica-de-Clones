#!/usr/bin/env node
/**
 * CI stage 7 — `container build` (cicd.md §1/§3, P17.09 AC-2/AC-3).
 *
 * Builds one image per architecture.md §2.1 process from the repository
 * root Dockerfile, tagged `<service>:<commit-sha>` — never a tag whose only
 * value is `latest` (AC-3). Pushes to this environment's ECR repository when
 * `ECR_REGISTRY` is configured (live AWS); otherwise builds and verifies
 * locally only, so this stage stays runnable without live AWS access.
 *
 * KNOWN GAP (discovered while verifying this stage, not introduced by it):
 * `apps/web`'s production image is built via `pnpm deploy --prod`, which
 * excludes devDependencies (typescript, @types/*). `apps/web/src/main.ts`
 * sets `dev = config.APP_ENV === 'development'` and, in dev mode, Next.js
 * tries to validate/install a TypeScript toolchain at boot, which crashes
 * immediately in this image. Concretely: **the real "development" AWS
 * environment's web container will crash on boot** with this same image,
 * because "development" is also the literal value that selects Next's dev
 * mode. This is a P1.02/P17 boundary conflict, not something to silently
 * work around by changing product code here — it needs a decision (e.g.
 * P1.02 keying dev-mode off `NODE_ENV` instead of `APP_ENV`) recorded
 * outside this file. This script's own verification below uses
 * `APP_ENV=staging` to test the property AC-4 actually asks for (SHA
 * agreement) without tripping over this gap, mirroring
 * test/workers/web-lifecycle.test.mjs's existing convention.
 */
import { execFileSync } from 'node:child_process';

const PROCESSES = ['web', 'api', 'worker-ai', 'worker-media', 'worker-social'];

/**
 * P17.09 AC-4 — "the commit SHA baked into each image matches what the
 * health endpoint reports." Only the two HTTP-serving processes have a
 * health route to ask (workers open no port — P1.09 AC-4); this is exactly
 * as much of AC-4 as applies to a process that has no HTTP surface at all.
 */
const HEALTH_CHECKS = {
  web: { port: 3000, path: '/api/health' },
  api: { port: 3000, path: '/api/v1/health' },
};

function run(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  return execFileSync(cmd, args, { stdio: opts.capture ? 'pipe' : 'inherit', encoding: opts.capture ? 'utf8' : undefined });
}

async function verifyShaAgreement(service, image, sha) {
  const { port, path } = HEALTH_CHECKS[service];
  const name = `vyra-container-build-verify-${service}-${process.pid}`;
  run('docker', ['rm', '-f', name]);
  run('docker', [
    'run', '-d', '--rm', '--name', name, '-p', `0:${port}`,
    // NOT APP_ENV=development: apps/web/src/main.ts runs Next in dev mode
    // whenever APP_ENV is literally "development", which needs devDependencies
    // this production image (`pnpm deploy --prod`) deliberately excludes —
    // see this file's header comment on the resulting gap. "staging" is
    // production-like and is what test/workers/web-lifecycle.test.mjs already
    // uses for the same reason.
    '-e', 'APP_ENV=staging', '-e', 'PROVIDER_MODE=mock', '-e', `COMMIT_SHA=${sha}`, '-e', 'HOST=0.0.0.0',
    image,
  ]);

  try {
    const hostPort = run('docker', ['inspect', '--format', `{{(index (index .NetworkSettings.Ports "${port}/tcp") 0).HostPort}}`, name], { capture: true }).trim();

    let lastError;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      try {
        const res = await fetch(`http://127.0.0.1:${hostPort}${path}`);
        const body = await res.json();
        if (body.commitSha !== sha) {
          throw new Error(`health endpoint reports commitSha "${body.commitSha}", expected "${sha}"`);
        }
        return; // Agreement verified.
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error(`${service}: never reached agreement — ${lastError}`);
  } finally {
    run('docker', ['rm', '-f', name]);
  }
}

async function main() {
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

    if (HEALTH_CHECKS[service]) {
      await verifyShaAgreement(service, localTag, sha);
      console.log(`OK    ${service}: running image's health endpoint reports commitSha=${sha}`);
    }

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

main().catch((error) => {
  console.error(`FAIL  container-build — ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});

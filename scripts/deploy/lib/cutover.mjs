/**
 * The cutover algorithm (P17.08 AC-3/AC-4, aws-topology.md §3: "pull new
 * image, health-check, cut over, keep previous image for rollback").
 *
 * A single EC2 host with fixed compute ports (no ALB — gate G-A has not
 * fired) cannot run the old and new containers on the same port at once, so
 * this validates the new image BEFORE ever touching the live container:
 * Docker's own HEALTHCHECK runs inside the candidate's network namespace and
 * reports status independent of whether a host port is published, so a
 * candidate can be proven healthy while the previous container keeps serving
 * every real request. Only a healthy candidate ever causes the live
 * container to stop. An unhealthy candidate is discarded and the previous
 * container is never touched — "previous image keeps serving" holds because
 * nothing about it changed.
 *
 * `run` is injected (a `(cmd, args) => {status, stdout, stderr}` function) so
 * this is testable without a real Docker daemon.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} opts
 * @param {string} opts.service - compose service name (web, api, worker-ai, ...)
 * @param {string} opts.image - full image reference to deploy (`<ecr-repo>:<sha>`)
 * @param {string} opts.composeFile
 * @param {string[]} opts.envArgs - `--env-file <path>` or `-e KEY=VALUE` args for the candidate
 * @param {number} [opts.healthTimeoutMs]
 * @param {number} [opts.pollIntervalMs]
 * @param {(cmd: string, args: string[]) => {status: number, stdout: string, stderr: string}} opts.run
 * @param {(ms: number) => Promise<void>} [opts.sleepFn] - injected in tests
 */
export async function cutoverService(opts) {
  const {
    service,
    image,
    composeFile,
    envArgs = [],
    healthTimeoutMs = 60_000,
    pollIntervalMs = 2_000,
    // Workers declare no HEALTHCHECK at all; this is how long one must stay
    // "running" (not "exited") before it counts as proven, independent of
    // the overall poll deadline above.
    noHealthcheckGraceMs = 10_000,
    run,
    sleepFn = sleep,
  } = opts;

  const candidateName = `vyra-${service}-candidate`;

  // Best-effort cleanup of a stale candidate from a previous aborted run.
  run('docker', ['rm', '-f', candidateName]);

  const pull = run('docker', ['pull', image]);
  if (pull.status !== 0) {
    return { ok: false, service, image, reason: 'image pull failed', detail: pull.stderr };
  }

  const start = run('docker', ['run', '-d', '--name', candidateName, '--network', 'none', ...envArgs, image]);
  if (start.status !== 0) {
    return { ok: false, service, image, reason: 'candidate failed to start', detail: start.stderr };
  }

  const startedAt = Date.now();
  const deadline = startedAt + healthTimeoutMs;
  let healthStatus = 'starting';
  while (Date.now() < deadline) {
    const inspect = run('docker', ['inspect', '--format', '{{.State.Health.Status}}', candidateName]);
    const reported = inspect.stdout.trim();

    if (reported === 'healthy' || reported === 'unhealthy') {
      healthStatus = reported;
      break;
    }

    // Workers declare no HEALTHCHECK (P1.09 AC-4 — no HTTP, no probe file):
    // `.State.Health.Status` is empty for them. Their liveness signal is
    // "still running past a short startup grace period" — an immediate
    // crash (e.g. a missing required config key) exits non-zero fast, which
    // this still catches.
    if (reported === '') {
      const state = run('docker', ['inspect', '--format', '{{.State.Status}}', candidateName]);
      if (state.stdout.trim() === 'exited') {
        healthStatus = 'unhealthy';
        break;
      }
      if (Date.now() - startedAt >= noHealthcheckGraceMs) {
        healthStatus = 'healthy'; // survived the grace period without a HEALTHCHECK to consult
        break;
      }
    }

    await sleepFn(pollIntervalMs);
  }

  if (healthStatus !== 'healthy') {
    // The candidate is discarded; the previous container was never touched.
    run('docker', ['rm', '-f', candidateName]);
    return { ok: false, service, image, reason: `candidate health status: ${healthStatus}` };
  }

  // Health proven — safe to discard the candidate and recreate the real,
  // port-bound service from the same (already-pulled, already cached) image.
  run('docker', ['rm', '-f', candidateName]);
  const swap = run('docker', ['compose', '-f', composeFile, 'up', '-d', '--no-deps', service]);
  if (swap.status !== 0) {
    return { ok: false, service, image, reason: 'swap failed after a healthy candidate', detail: swap.stderr };
  }

  return { ok: true, service, image };
}

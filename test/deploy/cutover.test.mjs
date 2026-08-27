import { describe, it, expect, vi } from 'vitest';
import { cutoverService } from '../../scripts/deploy/lib/cutover.mjs';

/** A scripted fake `docker` runner: returns canned responses per call, in order. */
function fakeRun(script) {
  const calls = [];
  let i = 0;
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    const response = script[Math.min(i, script.length - 1)];
    i += 1;
    return response;
  };
  return { run, calls };
}

const OK = { status: 0, stdout: '', stderr: '' };

describe('P17.08 AC-3 — cutover validates before it ever touches the live container', () => {
  it('a healthy candidate (web/api-style, HEALTHCHECK reports healthy) swaps in', async () => {
    const { run, calls } = fakeRun([
      OK, // rm -f candidate (best-effort cleanup)
      OK, // pull
      OK, // run -d candidate
      { status: 0, stdout: 'healthy\n', stderr: '' }, // inspect health
      OK, // rm -f candidate (post-validation cleanup)
      OK, // compose up -d service
    ]);

    const result = await cutoverService({
      service: 'api',
      image: 'vyra-development-api:abc123',
      composeFile: 'docker/docker-compose.yml',
      run,
      sleepFn: async () => {},
    });

    expect(result.ok).toBe(true);
    expect(calls.some((c) => c.includes('compose -f docker/docker-compose.yml up -d --no-deps api'))).toBe(true);
  });

  it('EX-P17-20: a candidate that never becomes healthy aborts — compose up is never called, previous container untouched', async () => {
    const { run, calls } = fakeRun([
      OK,
      OK,
      OK,
      { status: 0, stdout: 'unhealthy\n', stderr: '' },
      OK, // rm -f candidate
    ]);

    const result = await cutoverService({
      service: 'api',
      image: 'vyra-development-api:bad',
      composeFile: 'docker/docker-compose.yml',
      run,
      sleepFn: async () => {},
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toContain('unhealthy');
    expect(calls.some((c) => c.includes('compose') && c.includes('up'))).toBe(false);
  });

  it('a worker-style candidate (no HEALTHCHECK) that survives the grace period swaps in', async () => {
    const { run } = fakeRun([
      OK,
      OK,
      OK,
      { status: 0, stdout: '\n', stderr: '' }, // no health status configured
      { status: 0, stdout: 'running\n', stderr: '' }, // still running
      OK,
      OK,
    ]);

    const result = await cutoverService({
      service: 'worker-ai',
      image: 'vyra-development-worker-ai:abc123',
      composeFile: 'docker/docker-compose.yml',
      run,
      noHealthcheckGraceMs: 1,
      sleepFn: async () => {},
    });

    expect(result.ok).toBe(true);
  });

  it('a worker-style candidate that exits immediately aborts', async () => {
    const { run, calls } = fakeRun([
      OK,
      OK,
      OK,
      { status: 0, stdout: '\n', stderr: '' },
      { status: 0, stdout: 'exited\n', stderr: '' },
      OK,
    ]);

    const result = await cutoverService({
      service: 'worker-ai',
      image: 'vyra-development-worker-ai:bad',
      composeFile: 'docker/docker-compose.yml',
      run,
      sleepFn: async () => {},
    });

    expect(result.ok).toBe(false);
    expect(calls.some((c) => c.includes('compose') && c.includes('up'))).toBe(false);
  });

  it('an image pull failure aborts before any container is even created', async () => {
    const { run, calls } = fakeRun([OK, { status: 1, stdout: '', stderr: 'no such image' }]);

    const result = await cutoverService({
      service: 'api',
      image: 'vyra-development-api:missing',
      composeFile: 'docker/docker-compose.yml',
      run,
      sleepFn: async () => {},
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toContain('pull');
    expect(calls.some((c) => c.startsWith('docker run') || c.includes('run -d'))).toBe(false);
  });
});

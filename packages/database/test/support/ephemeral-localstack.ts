import { spawnSync } from 'node:child_process';

/**
 * Class 9 integration harness — ephemeral LocalStack SQS (`testing-strategy.md`
 * §1, P7.03).
 *
 * Mirrors `ephemeral-postgres.ts`'s resolution order, synchronous
 * module-scope-call shape and skip-not-pass semantics: `VYRA_TEST_SQS_ENDPOINT`
 * first, then a Docker container started here. A distinct container name and
 * host port from the P2 Postgres harness (`vyra-test-pg:55432`) — required by
 * the fast-track lane isolation rule, so this container never collides with a
 * concurrent worktree's own LocalStack.
 */

const IMAGE = 'localstack/localstack:3';
const CONTAINER = 'vyra-test-localstack-p7';
const HOST_PORT = 45_566;

export interface EphemeralLocalstack {
  endpoint: string;
  available: boolean;
  reason?: string;
}

function dockerAvailable(): boolean {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

function containerRunning(): boolean {
  const out = spawnSync(
    'docker',
    ['ps', '--filter', `name=^${CONTAINER}$`, '--format', '{{.Names}}'],
    { encoding: 'utf8' },
  );
  return out.stdout.trim() === CONTAINER;
}

function waitReady(timeoutMs = 90_000): boolean {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const health = spawnSync(
      'docker',
      ['exec', CONTAINER, 'curl', '-sf', 'http://localhost:4566/_localstack/health'],
      { encoding: 'utf8' },
    );
    if (health.status === 0 && /"sqs":\s*"(available|running)"/.test(health.stdout)) return true;
    spawnSync('sleep', ['1']);
  }
  return false;
}

/** Start (or reuse) an ephemeral LocalStack and return its SQS endpoint. */
export function startEphemeralLocalstack(): EphemeralLocalstack {
  const provided = process.env.VYRA_TEST_SQS_ENDPOINT;
  if (provided) return { endpoint: provided, available: true };

  if (!dockerAvailable()) {
    return {
      endpoint: '',
      available: false,
      reason: 'no VYRA_TEST_SQS_ENDPOINT and no Docker daemon; class 9 tests need real SQS semantics',
    };
  }

  const endpoint = `http://127.0.0.1:${HOST_PORT}`;

  if (!containerRunning()) {
    spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
    const run = spawnSync(
      'docker',
      [
        'run', '-d', '--name', CONTAINER,
        '-e', 'SERVICES=sqs',
        '-e', 'EAGER_SERVICE_LOADING=1',
        '-p', `${HOST_PORT}:4566`,
        IMAGE,
      ],
      { encoding: 'utf8' },
    );
    if (run.status !== 0) {
      return { endpoint: '', available: false, reason: `docker run failed: ${run.stderr}` };
    }
  }

  if (!waitReady()) {
    return { endpoint: '', available: false, reason: 'LocalStack SQS did not become ready in time' };
  }

  return { endpoint, available: true };
}

/** Tear the container down. No-op when an external endpoint was supplied. */
export function stopEphemeralLocalstack(): void {
  if (process.env.VYRA_TEST_SQS_ENDPOINT) return;
  if (process.env.VYRA_TEST_LOCALSTACK_KEEP === '1') return;
  spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
}

/** A unique queue name so parallel suites never share state. */
export const uniqueQueueName = (prefix: string): string =>
  `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

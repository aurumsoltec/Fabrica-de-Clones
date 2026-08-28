import { spawnSync } from 'node:child_process';
import {
  attachHarness,
  detachHarness,
  discoverHostPort,
  readHarnessState,
  withHarnessLock,
  writeHarnessState,
} from '../../../../test/support/harness-lock';

/**
 * Class 9 integration harness — ephemeral LocalStack SQS (`testing-strategy.md`
 * §1, P7.03).
 *
 * Mirrors `ephemeral-postgres.ts`'s resolution order, synchronous
 * module-scope-call shape and skip-not-pass semantics: `VYRA_TEST_SQS_ENDPOINT`
 * first, then a Docker container started here. A distinct container name,
 * required by the fast-track lane isolation rule, so this container never
 * collides with a concurrent worktree's own LocalStack. ADR-0036 — the host
 * port itself is OS-assigned (ephemeral), never a fixed constant, so it also
 * cannot collide with a fixed port an unrelated process on the same shared
 * machine happens to also bind.
 *
 * Creation and teardown are serialized through `harness-lock.ts` and
 * refcounted: within one lane, more than one integration suite (P7's own
 * plus P9's ingestion-queue suite) attaches to this same container from
 * separate vitest worker processes in one `pnpm test:integration` run.
 */

const IMAGE = 'localstack/localstack:3';
const CONTAINER = 'vyra-test-localstack-p7';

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

  return withHarnessLock(CONTAINER, () => {
    const knownPort = readHarnessState(CONTAINER, 'port');
    if (!containerRunning() || knownPort === undefined) {
      spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
      const run = spawnSync(
        'docker',
        [
          'run', '-d', '--name', CONTAINER,
          '-e', 'SERVICES=sqs',
          '-e', 'EAGER_SERVICE_LOADING=1',
          '-p', '127.0.0.1:0:4566',
          IMAGE,
        ],
        { encoding: 'utf8' },
      );
      if (run.status !== 0) {
        return { endpoint: '', available: false, reason: `docker run failed: ${run.stderr}` };
      }
      const hostPort = discoverHostPort(CONTAINER, 4566);
      writeHarnessState(CONTAINER, 'port', String(hostPort));
      writeHarnessState(CONTAINER, 'refcount', '0');
    }

    if (!waitReady()) {
      return { endpoint: '', available: false, reason: 'LocalStack SQS did not become ready in time' };
    }

    attachHarness(CONTAINER);
    const effectivePort = readHarnessState(CONTAINER, 'port')!;
    return { endpoint: `http://127.0.0.1:${effectivePort}`, available: true };
  });
}

/** Detach from the container; tear it down once the last process has. */
export function stopEphemeralLocalstack(): void {
  if (process.env.VYRA_TEST_SQS_ENDPOINT) return;
  if (process.env.VYRA_TEST_LOCALSTACK_KEEP === '1') return;
  withHarnessLock(CONTAINER, () => {
    if (detachHarness(CONTAINER) === 0) {
      spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
    }
  });
}

/** A unique queue name so parallel suites never share state. */
export const uniqueQueueName = (prefix: string): string =>
  `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

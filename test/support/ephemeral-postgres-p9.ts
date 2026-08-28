import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { attachHarness, detachHarness, discoverHostPort, readHarnessState, withHarnessLock, writeHarnessState } from './harness-lock';

/**
 * Class 2 integration harness for the P9 fast-track lane — mirrors
 * `ephemeral-postgres.ts` exactly (P2.01), but with a distinct container name
 * so this lane never collides with a concurrent worktree's own PostgreSQL
 * container, per the fast-track lane isolation rule (the same rule
 * `ephemeral-localstack.ts` already applies for P7's LocalStack container).
 * ADR-0036 — the host port itself is OS-assigned (ephemeral), never a fixed
 * constant, so this lane cannot collide with a fixed port an unrelated
 * process on the same shared machine happens to also bind.
 *
 * `vyra-test-pg` is the shared/default container other epics' suites use;
 * this file exists so P9's suites never touch it.
 *
 * Container creation, password discovery and teardown are serialized through
 * `harness-lock.ts` and refcounted, so two P9 suites sharing this container
 * in separate vitest worker processes attach/detach safely instead of racing
 * `docker run`/`docker rm` against each other.
 */

const IMAGE = 'pgvector/pgvector:pg16';

const CONTAINER = 'vyra-test-pg-p9';

export interface EphemeralPostgres {
  adminUrl: string;
  available: boolean;
  reason?: string;
}

function dockerAvailable(): boolean {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

function containerRunning(): boolean {
  const out = spawnSync('docker', ['ps', '--filter', `name=^${CONTAINER}$`, '--format', '{{.Names}}'], {
    encoding: 'utf8',
  });
  return out.stdout.trim() === CONTAINER;
}

function waitReady(user: string, database: string, timeoutMs = 60_000): boolean {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-U', user, '-d', database], {
      stdio: 'ignore',
    });
    if (ready.status === 0) return true;
    spawnSync('sleep', ['1']);
  }
  return false;
}

export function startEphemeralPostgres(): EphemeralPostgres {
  const provided = process.env.VYRA_TEST_DATABASE_URL_P9 ?? process.env.VYRA_TEST_DATABASE_URL;
  if (provided) return { adminUrl: provided, available: true };

  if (!dockerAvailable()) {
    return {
      adminUrl: '',
      available: false,
      reason:
        'no VYRA_TEST_DATABASE_URL_P9 and no Docker daemon; class 2 integration tests need a real PostgreSQL',
    };
  }

  const user = 'vyra_test';
  const database = 'vyra_test';

  return withHarnessLock(CONTAINER, () => {
    const knownPassword = readHarnessState(CONTAINER, 'password');
    if (!containerRunning() || knownPassword === undefined) {
      spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
      const password = `t${randomUUID().replace(/-/g, '')}`;
      const run = spawnSync(
        'docker',
        [
          'run', '-d', '--name', CONTAINER,
          '-e', `POSTGRES_USER=${user}`,
          '-e', `POSTGRES_PASSWORD=${password}`,
          '-e', `POSTGRES_DB=${database}`,
          '-p', '127.0.0.1:0:5432',
          IMAGE,
        ],
        { encoding: 'utf8' },
      );
      if (run.status !== 0) {
        return { adminUrl: '', available: false, reason: `docker run failed: ${run.stderr}` };
      }
      if (!waitReady(user, database)) {
        return { adminUrl: '', available: false, reason: 'PostgreSQL did not become ready in time' };
      }
      const hostPort = discoverHostPort(CONTAINER, 5432);
      writeHarnessState(CONTAINER, 'password', password);
      writeHarnessState(CONTAINER, 'port', String(hostPort));
      writeHarnessState(CONTAINER, 'refcount', '0');
    }
    attachHarness(CONTAINER);
    const effectivePassword = readHarnessState(CONTAINER, 'password')!;
    const effectivePort = readHarnessState(CONTAINER, 'port')!;
    return {
      adminUrl: `postgres://${user}:${effectivePassword}@127.0.0.1:${effectivePort}/${database}`,
      available: true,
    };
  });
}

export function stopEphemeralPostgres(): void {
  if (process.env.VYRA_TEST_DATABASE_URL_P9 || process.env.VYRA_TEST_DATABASE_URL) return;
  if (process.env.VYRA_TEST_PG_KEEP === '1') return;
  withHarnessLock(CONTAINER, () => {
    if (detachHarness(CONTAINER) === 0) {
      spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
    }
  });
}

export const uniqueDatabaseName = () => `vyra_t9_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

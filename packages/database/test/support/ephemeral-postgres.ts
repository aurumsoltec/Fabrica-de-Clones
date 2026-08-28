import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  attachHarness,
  detachHarness,
  discoverHostPort,
  readHarnessState,
  withHarnessLock,
  writeHarnessState,
} from '../../../../test/support/harness-lock';

/**
 * Class 2 integration harness — ephemeral PostgreSQL (`testing-strategy.md` §1).
 *
 * Established by P2.01 and reused by every later epic's integration gate. It
 * closes debt D-04, which recorded that class 2 was the only test class never
 * cited by its number.
 *
 * Resolution order:
 *
 *  1. `VYRA_TEST_DATABASE_URL` — a service container in CI, or a developer's own
 *     instance. Used verbatim.
 *  2. A Docker `pgvector/pgvector` container started here and torn down after.
 *
 * If neither is available the suite **skips rather than passes**: a tenancy
 * isolation test that silently no-ops is worse than one that is absent, because
 * it reports green for a property it never checked.
 *
 * Container creation, password discovery and teardown are all serialized
 * through `harness-lock.ts` and refcounted: within one fast-track lane,
 * vitest runs test files that share this container name in separate worker
 * processes, and each has its own module-scope state, so this can't rely on
 * an in-process singleton the way a single-process test runner could.
 */

const IMAGE = 'pgvector/pgvector:pg16';

const CONTAINER = 'vyra-test-pg';

export interface EphemeralPostgres {
  /** Superuser URL. Owns DDL in tests; the role split is exercised by P2.02. */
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

/**
 * Wait for the *real* server, not the initdb one.
 *
 * The postgres entrypoint boots a temporary server to run initdb and any init
 * scripts, then shuts it down and starts the real one. That temporary server is
 * deliberately started with `listen_addresses=''`, so it accepts Unix-socket
 * connections only.
 *
 * `pg_isready` defaults to the Unix socket, so it reports ready against the
 * temporary server — after which the restart drops whatever connected in the
 * meantime with "Connection terminated unexpectedly". The failure is
 * load-dependent, which makes it look like flakiness rather than a race.
 *
 * Probing over TCP (`-h 127.0.0.1`) is the fix: it cannot succeed until the
 * real server is listening, which is also the only server the tests can reach.
 */
function waitReady(user: string, database: string, timeoutMs = 60_000): boolean {
  const deadline = Date.now() + timeoutMs;
  let consecutive = 0;
  while (Date.now() < deadline) {
    const ready = spawnSync(
      'docker',
      ['exec', CONTAINER, 'pg_isready', '-h', '127.0.0.1', '-U', user, '-d', database],
      { stdio: 'ignore' },
    );
    // Require two consecutive successes: the restart window is narrow, and a
    // single probe can land either side of it.
    consecutive = ready.status === 0 ? consecutive + 1 : 0;
    if (consecutive >= 2) return true;
    spawnSync('sleep', ['1']);
  }
  return false;
}

/** Start (or reuse) an ephemeral PostgreSQL and return its admin URL. */
export function startEphemeralPostgres(): EphemeralPostgres {
  const provided = process.env.VYRA_TEST_DATABASE_URL;
  if (provided) return { adminUrl: provided, available: true };

  if (!dockerAvailable()) {
    return {
      adminUrl: '',
      available: false,
      reason:
        'no VYRA_TEST_DATABASE_URL and no Docker daemon; class 2 integration tests need a real PostgreSQL',
    };
  }

  const user = 'vyra_test';
  const database = 'vyra_test';

  return withHarnessLock(CONTAINER, () => {
    // Recreate whenever no other process is attached and holding it ready.
    // A container left over from a crashed process (refcount stuck above 0
    // with nothing actually attached) is indistinguishable from one that is
    // genuinely in use here, so a stale password state file is the signal —
    // its absence means no live process created this container's current
    // instance, so its password is unknowable and it must be recreated.
    const knownPassword = readHarnessState(CONTAINER, 'password');
    if (!containerRunning() || knownPassword === undefined) {
      spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
      // Local-only, ephemeral, never a real credential (FF-19 allows no
      // literal that looks like one; this one is generated per run anyway).
      const password = `t${randomUUID().replace(/-/g, '')}`;
      // ADR-0036 — `127.0.0.1:0` asks Docker/the kernel for a free ephemeral
      // host port rather than a fixed one, so this can never collide with an
      // unrelated process's own container on a shared machine.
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

/** Detach from the container; tear it down once the last process has. */
export function stopEphemeralPostgres(): void {
  if (process.env.VYRA_TEST_DATABASE_URL) return;
  if (process.env.VYRA_TEST_PG_KEEP === '1') return;
  withHarnessLock(CONTAINER, () => {
    if (detachHarness(CONTAINER) === 0) {
      spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
    }
  });
}

/** A unique database name so parallel suites never share state. */
export const uniqueDatabaseName = () => `vyra_t_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

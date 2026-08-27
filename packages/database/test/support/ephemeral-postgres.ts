import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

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
 */

const IMAGE = 'pgvector/pgvector:pg16';

/**
 * The generated container password for this process.
 *
 * Held in module scope rather than round-tripped through `process.env`: it is
 * credential-shaped, and FF-14 (P4.11) rightly bans credential-shaped
 * environment reads outside the SecretResolver. Keeping it here also stops it
 * leaking into any child process's environment.
 */
let containerPassword: string | undefined;
const CONTAINER = 'vyra-test-pg';
const HOST_PORT = 55432;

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
  // Local-only, ephemeral, never a real credential (FF-19 allows no literal
  // that looks like one; this one is generated per run anyway).
  const password = `t${randomUUID().replace(/-/g, '')}`;

  // Recreate whenever this process does not know the running container's
  // password. A container left over from an earlier run was created with a
  // different generated password, so reusing it would fail authentication.
  if (!containerRunning() || containerPassword === undefined) {
    spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
    const run = spawnSync(
      'docker',
      [
        'run', '-d', '--name', CONTAINER,
        '-e', `POSTGRES_USER=${user}`,
        '-e', `POSTGRES_PASSWORD=${password}`,
        '-e', `POSTGRES_DB=${database}`,
        '-p', `${HOST_PORT}:5432`,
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
    containerPassword = password;
  }

  const effectivePassword = containerPassword ?? password;
  return {
    adminUrl: `postgres://${user}:${effectivePassword}@127.0.0.1:${HOST_PORT}/${database}`,
    available: true,
  };
}

/** Tear the container down. No-op when an external URL was supplied. */
export function stopEphemeralPostgres(): void {
  if (process.env.VYRA_TEST_DATABASE_URL) return;
  if (process.env.VYRA_TEST_PG_KEEP === '1') return;
  spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
}

/** A unique database name so parallel suites never share state. */
export const uniqueDatabaseName = () => `vyra_t_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

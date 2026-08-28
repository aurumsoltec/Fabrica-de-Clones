import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * ADR-0036 — every `ephemeral-*.ts` harness binds its container to an
 * OS-assigned ("ephemeral", port 0) host port rather than a hardcoded
 * constant, so it can never collide with a fixed port an unrelated
 * process/container on the same shared machine happens to also bind (the
 * original P9/P10/P11/P13 fixed-port scheme could and did: an unrelated
 * repository's own test container took the exact port a VYRA lane assumed
 * was its own).
 *
 * The container's *creator* is the only process that can discover this
 * (`docker port` after `docker run -p 127.0.0.1:0:5432 ...`); every other
 * process attaching to an already-running container reads it back from
 * harness state (`readHarnessState(name, 'port')`) instead of assuming a
 * constant, the same pattern already used for the generated password.
 */
export function discoverHostPort(container: string, containerPort: number): number {
  const result = spawnSync('docker', ['port', container, `${containerPort}/tcp`], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`discoverHostPort: "docker port ${container} ${containerPort}/tcp" failed: ${result.stderr}`);
  }
  // One or more lines like "127.0.0.1:34567" (IPv4) / "[::1]:34567" (IPv6);
  // the loopback-only bind below means there is exactly one, but parsing the
  // trailing ":<port>" off whichever line is first is robust either way.
  const firstLine = result.stdout.trim().split('\n')[0] ?? '';
  const match = /:(\d+)$/.exec(firstLine);
  if (!match) {
    throw new Error(`discoverHostPort: could not parse a port from "docker port" output: ${JSON.stringify(result.stdout)}`);
  }
  return Number(match[1]);
}

/**
 * Cross-process coordination for a docker container shared by more than one
 * vitest worker process within a single `pnpm test:integration` run.
 *
 * Each `ephemeral-*.ts` harness already isolates its container name/port per
 * fast-track lane (`vyra-test-pg`, `vyra-test-pg-p9`, ... `vyra-test-pg-p13`,
 * `vyra-test-localstack-p7`), so two *lanes* — two worktrees, two concurrent
 * `pnpm test:integration` runs — never collide. What that isolation does not
 * cover is two *test files inside the same lane* that both resolve to the
 * same container name (e.g. two P13 suites both starting `vyra-test-pg-p13`):
 * vitest runs them in separate worker processes, each with its own module
 * state, so the create-or-attach decision and the generated password race
 * across processes without a cross-process mutex.
 *
 * `mkdir` on a POSIX filesystem is atomic, so it doubles as that mutex; a
 * small state directory alongside it lets a process that finds the container
 * already running read back the state (e.g. the real password) instead of
 * guessing one of its own.
 */

const LOCK_ROOT = join(tmpdir(), 'vyra-test-harness');

function lockDir(name: string): string {
  return join(LOCK_ROOT, `${name}.lock`);
}

function stateDir(name: string): string {
  return join(LOCK_ROOT, `${name}.state`);
}

/** True once a process no longer exists (a signal-0 kill probes liveness without sending anything). */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/**
 * A lock directory whose `pid` file names a process that no longer exists
 * was left behind by a holder that was killed (SIGKILL, an OOM, a forced
 * task stop) rather than one that released it through `releaseLock`'s
 * `finally` — Node never ran that handler. Left alone, this is a permanent
 * deadlock: every future `acquireLock` for this name spins to its own
 * timeout forever, which is exactly what happened here (observed: every
 * T01-T12 class-5 case failing on the same "timed out after 60000ms",
 * traced to a `vyra-test-pg.lock` directory hours older than the run that
 * hit it). Reclaiming a lock whose owner is provably dead is safe: nothing
 * alive can still be relying on it.
 */
function reclaimIfStale(dir: string): void {
  const pidFile = join(dir, 'pid');
  if (!existsSync(pidFile)) return; // pre-existing lock dir from before this check existed; leave the timeout as the fallback
  const pid = Number(readFileSync(pidFile, 'utf8'));
  if (Number.isFinite(pid) && !processAlive(pid)) {
    rmSync(dir, { recursive: true, force: true });
  }
}

function acquireLock(name: string, timeoutMs = 60_000): void {
  mkdirSync(LOCK_ROOT, { recursive: true });
  const dir = lockDir(name);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      mkdirSync(dir);
      writeFileSync(join(dir, 'pid'), String(process.pid), 'utf8');
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      reclaimIfStale(dir);
      if (Date.now() > deadline) {
        throw new Error(`vyra test harness lock for "${name}" timed out after ${timeoutMs}ms`);
      }
      spawnSync('sleep', ['0.1']);
    }
  }
}

function releaseLock(name: string): void {
  rmSync(lockDir(name), { recursive: true, force: true });
}

/** Run `fn` while holding the cross-process mutex for container `name`. */
export function withHarnessLock<T>(name: string, fn: () => T): T {
  acquireLock(name);
  try {
    return fn();
  } finally {
    releaseLock(name);
  }
}

function stateFile(name: string, key: string): string {
  return join(stateDir(name), key);
}

export function readHarnessState(name: string, key: string): string | undefined {
  const file = stateFile(name, key);
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

export function writeHarnessState(name: string, key: string, value: string): void {
  mkdirSync(stateDir(name), { recursive: true });
  writeFileSync(stateFile(name, key), value, 'utf8');
}

export function clearHarnessState(name: string): void {
  rmSync(stateDir(name), { recursive: true, force: true });
}

/**
 * Increment the attached-process count for container `name` and return the
 * new count. Call only while holding `withHarnessLock`.
 */
export function attachHarness(name: string): number {
  const next = Number(readHarnessState(name, 'refcount') ?? '0') + 1;
  writeHarnessState(name, 'refcount', String(next));
  return next;
}

/**
 * Decrement the attached-process count for container `name` and return the
 * new count (0 means the caller was the last attached process and is
 * responsible for tearing the container down). Call only while holding
 * `withHarnessLock`.
 */
export function detachHarness(name: string): number {
  const next = Math.max(0, Number(readHarnessState(name, 'refcount') ?? '0') - 1);
  if (next === 0) writeHarnessState(name, 'refcount', '0');
  else writeHarnessState(name, 'refcount', String(next));
  return next;
}

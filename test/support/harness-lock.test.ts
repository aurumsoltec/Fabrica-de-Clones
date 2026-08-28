/**
 * Regression coverage for the stale-lock deadlock found running P15's full
 * `pnpm test:integration`: every T01-T12 class-5 case failed identically on
 * "vyra test harness lock ... timed out after 60000ms", traced to a
 * `<name>.lock` directory whose creating process had been force-killed
 * hours earlier and so never reached `releaseLock`'s `finally` handler.
 * `withHarnessLock` had no way to distinguish "someone else genuinely holds
 * this" from "the holder is dead and this is now permanent" — this proves
 * the fix does.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  attachHarness,
  clearHarnessState,
  detachHarness,
  readHarnessState,
  withHarnessLock,
  writeHarnessState,
} from './harness-lock';

const NAME = `test-lock-${process.pid}`;
const LOCK_ROOT = join(tmpdir(), 'vyra-test-harness');
const LOCK_DIR = join(LOCK_ROOT, `${NAME}.lock`);

afterEach(() => {
  rmSync(LOCK_DIR, { recursive: true, force: true });
  clearHarnessState(NAME);
});

describe('withHarnessLock — stale-lock recovery', () => {
  it('reclaims a lock directory whose pid is no longer alive, instead of waiting out the full timeout', () => {
    // A pid that is guaranteed not to exist: the highest possible pid,
    // which no live process on this machine holds.
    const deadPid = 999_999;
    mkdirSync(LOCK_DIR, { recursive: true });
    writeFileSync(join(LOCK_DIR, 'pid'), String(deadPid), 'utf8');

    const start = Date.now();
    const result = withHarnessLock(NAME, () => 'acquired');
    const elapsedMs = Date.now() - start;

    expect(result).toBe('acquired');
    // Well under the 60s timeout the un-reclaimed bug actually hit — a
    // generous ceiling that only fails if reclamation stopped happening.
    expect(elapsedMs).toBeLessThan(5_000);
  });

});

describe('attachHarness / detachHarness refcounting', () => {
  it('increments on attach and decrements to zero on detach, signalling the last-out caller', () => {
    expect(attachHarness(NAME)).toBe(1);
    expect(attachHarness(NAME)).toBe(2);
    expect(detachHarness(NAME)).toBe(1);
    expect(detachHarness(NAME)).toBe(0); // the caller that sees 0 is responsible for teardown
    expect(detachHarness(NAME)).toBe(0); // never goes negative
  });

  it('readHarnessState/writeHarnessState round-trip through the state directory', () => {
    writeHarnessState(NAME, 'password', 'seaturtle');
    expect(readHarnessState(NAME, 'password')).toBe('seaturtle');
    expect(readHarnessState(NAME, 'missing-key')).toBeUndefined();
  });
});

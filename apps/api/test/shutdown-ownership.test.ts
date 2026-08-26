import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startApi } from '../src/main';

/**
 * Review finding 4 — one owner of the process lifecycle.
 *
 * `app.enableShutdownHooks()` registers its own SIGTERM/SIGINT listeners that
 * call `app.close()`. Combined with the explicit handlers in `startApi`, that
 * made Nest a second owner of the same lifecycle: two listeners per signal, two
 * `app.close()` calls, and no single place deciding the exit code.
 *
 * These tests pin the single-owner property so it cannot regress.
 */

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.APP_ENV = 'development';
  process.env.PROVIDER_MODE = 'mock';
  process.env.COMMIT_SHA = 'ownersha01';
  process.env.LOG_LEVEL = 'fatal';
  process.env.HOST = '127.0.0.1';
});

afterEach(() => {
  process.env = { ...originalEnv };
});

/** Count only the listeners this process added, ignoring the runner's own. */
interface SignalBaseline {
  SIGTERM: number;
  SIGINT: number;
}

async function withHandlers<T>(fn: (before: SignalBaseline) => Promise<T>): Promise<T> {
  const before: SignalBaseline = {
    SIGTERM: process.listenerCount('SIGTERM'),
    SIGINT: process.listenerCount('SIGINT'),
  };
  return fn(before);
}

describe('exactly one owner registers signal listeners', () => {
  it('adds one SIGTERM and one SIGINT listener, not two', async () => {
    await withHandlers(async (before) => {
      const handle = await startApi({
        port: 0,
        installSignalHandlers: true,
        onExit: () => {},
      });

      // One listener each: ours. Nest adds none, because enableShutdownHooks
      // is not called.
      expect(process.listenerCount('SIGTERM') - before.SIGTERM).toBe(1);
      expect(process.listenerCount('SIGINT') - before.SIGINT).toBe(1);

      await handle.shutdown('cleanup');
      process.removeAllListeners('SIGTERM');
      process.removeAllListeners('SIGINT');
    });
  }, 60_000);

  it('registers no listener when the caller owns the lifecycle', async () => {
    await withHandlers(async (before) => {
      const handle = await startApi({ port: 0, installSignalHandlers: false });
      expect(process.listenerCount('SIGTERM') - before.SIGTERM).toBe(0);
      expect(process.listenerCount('SIGINT') - before.SIGINT).toBe(0);
      await handle.shutdown('cleanup');
    });
  }, 60_000);
});

/**
 * `NestFactory.create` returns a Proxy, so spying on `app.close` is not
 * observable from inside `startApi`. The shutdown body is counted instead, via
 * an injected logger — which is the property under test anyway: the shutdown
 * sequence, and therefore `app.close()`, must run exactly once.
 */
function recordingLogger() {
  const lines: Array<{ msg: string; fields?: Record<string, unknown> }> = [];
  const noop = () => {};
  const record = (msg: string, fields?: Record<string, unknown>) => lines.push({ msg, fields });
  return {
    lines,
    logger: {
      fatal: noop,
      error: noop,
      warn: noop,
      info: record,
      debug: noop,
      trace: noop,
      child: () => recordingLogger().logger,
    },
  };
}

const countOf = (lines: Array<{ msg: string }>, msg: string) =>
  lines.filter((l) => l.msg === msg).length;

describe('the shutdown sequence runs exactly once', () => {
  it('a repeated shutdown does not close the application twice', async () => {
    const { lines, logger } = recordingLogger();
    const handle = await startApi({ port: 0, installSignalHandlers: false, logger });

    await handle.shutdown('SIGTERM');
    await handle.shutdown('SIGTERM');
    await handle.shutdown('SIGINT');

    expect(countOf(lines, 'shutdown requested'), 'shutdown must start once').toBe(1);
    expect(countOf(lines, 'shutdown complete'), 'app.close must run once').toBe(1);
  }, 60_000);

  it('SIGTERM executes a single shutdown', async () => {
    const { lines, logger } = recordingLogger();
    const handle = await startApi({ port: 0, installSignalHandlers: false, logger });

    await handle.shutdown('SIGTERM');

    expect(countOf(lines, 'shutdown requested')).toBe(1);
    expect(countOf(lines, 'shutdown complete')).toBe(1);
    expect(lines.find((l) => l.msg === 'shutdown requested')?.fields?.signal).toBe('SIGTERM');
  }, 60_000);

  it('SIGINT executes a single shutdown', async () => {
    const { lines, logger } = recordingLogger();
    const handle = await startApi({ port: 0, installSignalHandlers: false, logger });

    await handle.shutdown('SIGINT');

    expect(countOf(lines, 'shutdown requested')).toBe(1);
    expect(countOf(lines, 'shutdown complete')).toBe(1);
    expect(lines.find((l) => l.msg === 'shutdown requested')?.fields?.signal).toBe('SIGINT');
  }, 60_000);

  it('concurrent signals share a single shutdown', async () => {
    const { lines, logger } = recordingLogger();
    const handle = await startApi({ port: 0, installSignalHandlers: false, logger });

    // Two signals racing, as an orchestrator sending SIGINT then SIGTERM would.
    const codes = await Promise.all([handle.shutdown('SIGTERM'), handle.shutdown('SIGINT')]);

    expect(countOf(lines, 'shutdown complete')).toBe(1);
    expect(codes).toEqual([0, 0]);
  }, 60_000);

  it('returns exit code zero', async () => {
    const handle = await startApi({ port: 0, installSignalHandlers: false });
    await expect(handle.shutdown('SIGTERM')).resolves.toBe(0);
  }, 60_000);
});

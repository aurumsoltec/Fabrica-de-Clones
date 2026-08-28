/**
 * P1.02 AC-4 — `apps/web` is one of the five architecture.md §2.1 processes and
 * must exist as a real, buildable, bootable workspace.
 *
 * Epic P1 AE4 requires all five processes to boot and shut down cleanly.
 * These tests spawn the built web process and assert exactly that — process
 * lifecycle, not product behaviour (P15 onward owns the actual surfaces).
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';

const ROOT = process.cwd();
const WEB = join(ROOT, 'apps', 'web');

/**
 * The web process is the only one of the five that needs a compiled artifact
 * before it can boot. cicd.md §1 puts `build` at stage 6, after the `unit`
 * stage that runs this suite, so the suite builds on demand rather than
 * assuming a build has already happened. On a warm tree this is a no-op.
 */
beforeAll(() => {
  if (existsSync(join(WEB, 'dist', 'main.js')) && existsSync(join(WEB, '.next'))) return;
  // `@vyra/web...` (trailing ellipsis) builds web *and its workspace
  // dependencies*: the build config resolves @vyra/* from each package's dist,
  // so config and observability must be compiled first.
  const build = spawnSync('pnpm', ['--filter', '@vyra/web...', 'build'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 600_000,
  });
  if (build.status !== 0) {
    throw new Error(`apps/web build failed:\n${build.stdout}\n${build.stderr}`);
  }
}, 600_000);

/** A free-ish high port so the suite never collides with a dev server. */
const PORT = 34517;

const env = (extra = {}) => ({
  PATH: process.env.PATH ?? '',
  APP_ENV: 'staging', // production-like: uses the prebuilt .next output
  PROVIDER_MODE: 'mock',
  COMMIT_SHA: 'websha123',
  LOG_LEVEL: 'info',
  PORT: String(PORT),
  HOST: '127.0.0.1',
  ...extra,
});

/** Boot the built process, wait for "web started", run `probe`, then SIGTERM. */
function bootThenSignal(probe, signal = 'SIGTERM', childEnv = env()) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(WEB, 'dist', 'main.js')], {
      cwd: WEB,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let acted = false;
    let probeResult = null;

    child.stdout.on('data', async (chunk) => {
      stdout += chunk;
      if (!acted && stdout.includes('web started')) {
        acted = true;
        if (probe) {
          try {
            probeResult = await probe();
          } catch (error) {
            probeResult = { error: String(error) };
          }
        }
        child.kill(signal);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('close', (code, closedBy) =>
      resolve({ code, closedBy, stdout, stderr, probeResult }),
    );

    setTimeout(() => child.kill('SIGKILL'), 60_000);
  });
}

describe('apps/web exists as a real workspace (P1.02 AC-4)', () => {
  it('is a Next.js App Router application (ADR-0003)', () => {
    const pkg = JSON.parse(readFileSync(join(WEB, 'package.json'), 'utf8'));
    expect(pkg.dependencies.next).toBeDefined();
    expect(pkg.dependencies.react).toBeDefined();
    expect(existsSync(join(WEB, 'src', 'app', 'layout.tsx'))).toBe(true);
    expect(existsSync(join(WEB, 'src', 'app', 'page.tsx'))).toBe(true);
  });

  it('is buildable and has produced a build', () => {
    expect(existsSync(join(WEB, '.next')), 'run `pnpm build` first').toBe(true);
    expect(existsSync(join(WEB, 'dist', 'main.js'))).toBe(true);
  });

  it('declares only the workspace edges its manifest permits', () => {
    const pkg = JSON.parse(readFileSync(join(WEB, 'package.json'), 'utf8'));
    // P15.01 AC-1 added @vyra/ui — apps/web's one design-system dependency;
    // @vyra/contracts and @vyra/security remain absent (ADR-0003: apps/web
    // is a pure HTTP client of apps/api).
    expect([...pkg.vyra.allowedDependencies].sort()).toEqual([
      '@vyra/config',
      '@vyra/observability',
      '@vyra/ui',
    ]);
    const edges = Object.keys(pkg.dependencies).filter((d) => d.startsWith('@vyra/'));
    expect(edges.sort()).toEqual(['@vyra/config', '@vyra/observability', '@vyra/ui']);
  });
});

describe('apps/web boots and shuts down cleanly (epic P1 AE4)', () => {
  it('boots with typed configuration from packages/config', async () => {
    const result = await bootThenSignal(null);
    const started = result.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .find((l) => l.msg === 'web started');

    expect(started, result.stdout + result.stderr).toBeDefined();
    expect(started.service).toBe('web');
    expect(started.appEnv).toBe('staging');
    expect(started.commitSha).toBe('websha123');
  }, 90_000);

  it('exits zero on SIGTERM', async () => {
    const result = await bootThenSignal(null, 'SIGTERM');
    expect(result.code, result.stderr).toBe(0);
    expect(result.closedBy).toBeNull();
    expect(result.stdout).toContain('shutdown complete');
  }, 90_000);

  it('exits zero on SIGINT', async () => {
    const result = await bootThenSignal(null, 'SIGINT');
    expect(result.code, result.stderr).toBe(0);
  }, 90_000);

  it('serves a liveness signal carrying the running commit SHA (cicd.md §3)', async () => {
    const result = await bootThenSignal(async () => {
      const response = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      return { status: response.status, body: await response.json() };
    });

    expect(result.probeResult?.status).toBe(200);
    expect(result.probeResult?.body).toMatchObject({
      status: 'ok',
      process: 'web',
      commitSha: 'websha123',
    });
  }, 90_000);

  it('exits non-zero when a required key is absent (EX-P1-03)', () => {
    const result = spawnSync(process.execPath, [join(WEB, 'dist', 'main.js')], {
      cwd: WEB,
      env: { PATH: process.env.PATH ?? '' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('APP_ENV');
    expect(result.stdout).not.toContain('web started');
  }, 90_000);
});

// The P1-era `describe('apps/web mounts zero product behaviour', ...)` block
// that lived here asserted apps/web carried no product route, no design
// system and exactly two files, by design, until the epic that was always
// going to add them (P15) did. That epic has now landed real Portal/Studio/
// Control routes and the P18 design system — those assertions' job was to
// fail exactly when this happened, which is what removing them here
// records, rather than widening their exclusion lists to paper over it.

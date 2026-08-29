/**
 * P1.08 verification gate — "`apps/api` boots in CI; the health route returns
 * the commit SHA; ... a fail-fast boot test exits non-zero on a missing key."
 *
 * Spawns the real process, like the other four §2.1 processes.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT = process.cwd();
const API = join(ROOT, 'apps', 'api');
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');
const PORT = 34611;

const env = (extra = {}) => ({
  PATH: process.env.PATH ?? '',
  APP_ENV: 'development',
  PROVIDER_MODE: 'mock',
  COMMIT_SHA: 'apisha7788',
  LOG_LEVEL: 'info',
  PORT: String(PORT),
  HOST: '127.0.0.1',
  // P3 — the identity module needs a live VyraDatabase; NFR-12 environment
  // scoping requires the URL to name "development". pg.Pool is lazy (no
  // connection attempt until a query runs), so no reachable PostgreSQL is
  // needed for this suite, which never calls an identity route or posts to
  // the webhook route.
  DATABASE_URL: 'postgres://vyra_app:x@127.0.0.1:5432/vyra_development',
  ...extra,
});

function bootThenSignal(probe, signal = 'SIGTERM', childEnv = env()) {
  return new Promise((resolve) => {
    const child = spawn(TSX, [join(API, 'src', 'main.ts')], {
      cwd: API,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let acted = false;
    let probeResult = null;

    child.stdout.on('data', async (chunk) => {
      stdout += chunk;
      if (!acted && stdout.includes('api started')) {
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

    child.on('close', (code, closedBy) => resolve({ code, closedBy, stdout, stderr, probeResult }));
    setTimeout(() => child.kill('SIGKILL'), 60_000);
  });
}

describe('AC-1 — apps/api boots as a NestJS application with typed configuration', () => {
  it('boots and announces its environment', async () => {
    const result = await bootThenSignal(null);
    const started = result.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .find((l) => l.msg === 'api started');

    expect(started, result.stdout + result.stderr).toBeDefined();
    expect(started.service).toBe('api');
    expect(started.providerMode).toBe('mock');
    expect(started.commitSha).toBe('apisha7788');
  }, 90_000);

  it('exits zero on SIGTERM', async () => {
    const result = await bootThenSignal(null, 'SIGTERM');
    expect(result.code, result.stderr).toBe(0);
    expect(result.closedBy).toBeNull();
    expect(result.stdout).toContain('shutdown complete');
  }, 90_000);

  it('exits zero on SIGINT', async () => {
    const result = await bootThenSignal(null, 'SIGINT');
    expect(result.code).toBe(0);
  }, 90_000);
});

describe('EX-P1-04 — a missing key exits non-zero BEFORE binding a port', () => {
  it('exits 1 and never reports readiness', () => {
    const result = spawnSync(TSX, [join(API, 'src', 'main.ts')], {
      cwd: API,
      env: { PATH: process.env.PATH ?? '' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('APP_ENV');
    expect(result.stdout).not.toContain('api started');
  }, 90_000);

  it('leaves the port unbound', async () => {
    const probePort = 34612;
    const result = spawnSync(TSX, [join(API, 'src', 'main.ts')], {
      cwd: API,
      env: { PATH: process.env.PATH ?? '', PORT: String(probePort) },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(result.status).toBe(1);

    // Nothing is listening: configuration is parsed before the framework starts.
    await expect(
      fetch(`http://127.0.0.1:${probePort}/api/v1/health`, {
        signal: AbortSignal.timeout(2000),
      }),
    ).rejects.toThrow();
  }, 90_000);
});

describe('AC-4 — the health route returns the running commit SHA over HTTP', () => {
  it('serves GET /api/v1/health', async () => {
    const result = await bootThenSignal(async () => {
      const response = await fetch(`http://127.0.0.1:${PORT}/api/v1/health`);
      return { status: response.status, body: await response.json() };
    });

    expect(result.probeResult?.status).toBe(200);
    expect(result.probeResult?.body).toEqual({ status: 'ok', commitSha: 'apisha7788' });
  }, 90_000);
});

describe('AC-5 — apps/api\'s dependency edges are exactly what P1, P3, P5 and P7 declare', () => {
  /**
   * Wave 1 (P1.08) shipped exactly `config`, `contracts`, `observability` —
   * that snapshot is history now, verifiable in the P1 commits, not a live
   * invariant: `architecture.md` §2.2 always intended `apps/api` to gain
   * `database` and `security` once a real domain module needed them, and P3's
   * `identity` module (module 1, architecture.md §4) is that module.
   * `providers` joined in P5: `digital-twin` and `voice-identity` (modules 5
   * and 6) construct `AvatarProvider`/`VoiceProvider` instances (mock by
   * default — GATE-HG02, GATE-EL01) and pass them into the module graph from
   * `main.ts`, so the edge is `apps/api`'s, not worker-only anymore. `security`
   * also serves P7.06's webhook signature-verification port, alongside P3's
   * password/session/MFA primitives. What remains invariant is that the edge
   * set is *exactly* declared — no undeclared or accidental dependency —
   * which these tests still check against the current, wider, equally exact
   * set.
   */
  const EXPECTED_EDGES = [
    '@vyra/config',
    '@vyra/contracts',
    '@vyra/database',
    '@vyra/observability',
    '@vyra/providers',
    '@vyra/security',
  ];

  it('declares exactly that set', () => {
    const pkg = JSON.parse(readFileSync(join(API, 'package.json'), 'utf8'));
    expect([...pkg.vyra.allowedDependencies].sort()).toEqual(EXPECTED_EDGES);
  });

  it('has no workspace edge outside that set', () => {
    const pkg = JSON.parse(readFileSync(join(API, 'package.json'), 'utf8'));
    const edges = Object.keys(pkg.dependencies).filter((d) => d.startsWith('@vyra/'));
    expect(edges.sort()).toEqual(EXPECTED_EDGES);
  });

  it('imports @vyra/database (identity P3 / webhook intake P7.06) and @vyra/providers (digital-twin/voice-identity, P5)', () => {
    // The webhook intake's own module/controller and the two bootstrap files
    // that wire it in are excluded: they prove nothing about whether the
    // *domain* modules (identity, governance) still use these packages, which
    // is the property this test actually pins.
    const exempt = new Set([
      'webhooks/webhooks.controller.ts',
      'webhooks/webhooks.module.ts',
      'app.module.ts',
      'main.ts',
    ]);
    const source = readdirSync(join(API, 'src'), { recursive: true })
      .filter((f) => typeof f === 'string' && f.endsWith('.ts'))
      .map((f) => f.split(sep).join('/'))
      .filter((f) => !exempt.has(f))
      .map((f) => readFileSync(join(API, 'src', f), 'utf8'))
      .join('\n');
    expect(source).toContain('@vyra/database');
    expect(source).toContain('@vyra/providers');
  });

  it('FF-04 covers apps/* and is green', () => {
    const result = spawnSync(
      process.execPath,
      [join(ROOT, 'scripts', 'fitness', 'ff-04-dependency-graph.mjs')],
      { encoding: 'utf8' },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });
});

describe('AC-6 — apps/api is stateless (NFR-11, precursor to FF-21)', () => {
  const snapshot = (dir) => {
    const out = [];
    const walk = (d) => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        if (['node_modules', 'dist', '.git'].includes(entry.name)) continue;
        const full = join(d, entry.name);
        if (entry.isDirectory()) walk(full);
        else out.push(`${full}:${statSync(full).size}`);
      }
    };
    walk(dir);
    return out.sort();
  };

  it('writes nothing to local disk during boot or a health request', async () => {
    const before = snapshot(API);
    await bootThenSignal(async () => {
      await fetch(`http://127.0.0.1:${PORT}/api/v1/health`);
      return null;
    });
    expect(snapshot(API)).toEqual(before);
  }, 90_000);

  /**
   * `src/openapi/` is build-time tooling: `pnpm openapi:generate` writes
   * docs/api/openapi.yaml. It is never reachable from the server, which the
   * next test proves — so excluding it here is an exclusion, not a loophole.
   */
  const RUNTIME_SOURCE = (file) => file.endsWith('.ts') && !file.startsWith('openapi/');

  it('contains no filesystem write call in any runtime source file', () => {
    const files = readdirSync(join(API, 'src'), { recursive: true }).filter(
      (f) => typeof f === 'string' && RUNTIME_SOURCE(f),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(join(API, 'src', file), 'utf8');
      expect(source, `${file} writes to disk`).not.toMatch(
        /writeFile|appendFile|createWriteStream|mkdirSync|useStaticAssets/,
      );
    }
  });

  it('the OpenAPI generator is not reachable from the running application', () => {
    // Walk the import graph from main.ts. If src/openapi/ never appears, the
    // generator's writeFileSync cannot execute inside the server process.
    const seen = new Set();
    const visit = (relative) => {
      if (seen.has(relative)) return;
      seen.add(relative);
      const path = join(API, 'src', relative);
      if (!existsSync(path)) return;
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(/from\s+'(\.[^']+)'/g)) {
        const target = join(relative, '..', match[1]).replace(/\\/g, '/');
        visit(target.endsWith('.ts') ? target : `${target}.ts`);
      }
    };
    visit('main.ts');

    const reachable = [...seen];
    expect(reachable, 'main.ts must not reach the generator').not.toContain(
      'openapi/generate.ts',
    );
    expect(reachable.some((f) => f.startsWith('openapi/'))).toBe(false);
    // Sanity: the walk actually traversed something.
    expect(reachable).toContain('app.module.ts');
  });
});

describe('AC-2 — the module layout has a single, still-honoured registration point', () => {
  it('has a single documented domain-module registration point', () => {
    const appModule = readFileSync(join(API, 'src', 'app.module.ts'), 'utf8');
    expect(appModule).toContain('DOMAIN_MODULES');
    expect(existsSync(join(API, 'src', 'modules', 'README.md'))).toBe(true);
  });

  /**
   * Epic P1 NG1 forbade shipping any of `architecture.md` §4's 23 modules
   * ahead of the epic that owns it — true of wave 1 as a historical fact, and
   * still true today: no module is registered ahead of its epic. `identity`
   * (module 1) is P3's; `digital-identity`, `digital-twin`, `voice-identity`
   * and `governance` (modules 4, 5, 6, 21) are P5's; `content` and `workflow`
   * (modules 8, 10) are P8's — not a placeholder, not a module some other
   * epic owns.
   *
   * `identity`, `governance`, `content` and `workflow` all need a live
   * `VyraDatabase` at boot, so none sits in the static, options-free
   * `DOMAIN_MODULES` array a later options-free module still would;
   * `app.module.ts` documents why. `digital-identity`, `digital-twin` and
   * `voice-identity` are registered only nested inside `governance`'s own
   * `imports` (its declared `allowedDependencies`), never a second time at
   * `AppModule`'s top level — that is what keeps each of their controllers
   * bound exactly once; `workflow` reuses that same built `governance`
   * instance rather than importing `digital-twin`/`voice-identity` itself
   * (P8.08's `WorkflowModuleOptions.governanceModule` doc comment). `
   * DOMAIN_MODULES` itself stays empty, which is what the first assertion
   * below still pins.
   */
  it('registers exactly the modules the current epic state owns (P3: identity; P5: governance + its dependencies; P8: content, workflow; P13: calendar, social-connections; P14: performance; P15: commercial, knowledge gap closure)', () => {
    const appModule = readFileSync(join(API, 'src', 'app.module.ts'), 'utf8');
    expect(appModule).toMatch(/DOMAIN_MODULES[^=]*=\s*\[\s*\]/);
    expect(appModule).toContain('IdentityModule');
    expect(appModule).toContain('GovernanceModule');
    expect(appModule).toContain('ContentModule');
    expect(appModule).toContain('WorkflowModule');
    expect(appModule).toContain('CalendarModule');
    expect(appModule).toContain('SocialConnectionsModule');
    expect(appModule).toContain('PerformanceModule');
    // P15 gap closure — the HTTP surface `api-contracts.md` §3.5/§5 and
    // §3.6/§4 fix over modules 16/17 (`commercial`) and 9 (`knowledge`)'s
    // already-built repository layer.
    expect(appModule).toContain('CommercialModule');
    expect(appModule).toContain('KnowledgeModule');
    // P16.06 — the in-app notification read path (OQ-P16-02).
    expect(appModule).toContain('NotificationsModule');

    const modules = readdirSync(join(API, 'src', 'modules'), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(modules).toEqual([
      'calendar', 'commercial', 'content', 'digital-identity', 'digital-twin', 'governance', 'identity',
      'knowledge', 'notifications', 'performance', 'social-connections', 'voice-identity', 'workflow',
    ]);
  });
});

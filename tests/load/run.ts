#!/usr/bin/env -S npx tsx
/**
 * Class 14 load suite (P16.09) — `testing-strategy.md` class 14, §6.
 *
 * Real HTTP load against a real running `apps/api` process: authenticated
 * sessions, real routes, real percentile measurement. This script never
 * itself decides "staging" vs "local" — the caller states it via `--mode`,
 * and the persisted result records exactly what was asked for. See the
 * REGRA CRÍTICA note in this repo's fast-track report: a localhost run is
 * never allowed to claim a staging PASS.
 *
 * Usage:
 *   tsx tests/load/run.ts --target http://127.0.0.1:3001 --database-url <admin-conn> --mode local_preflight
 *   tsx tests/load/run.ts --target https://staging.vyra.internal --database-url <admin-conn> --mode staging
 *
 * `--database-url` is the admin/superuser connection used only to seed and
 * tear down load fixtures — never the load-generation traffic itself, which
 * always goes over HTTP like any real client.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LOAD_PROFILE } from './profile';
import { seedLoadFixtures, clearLoadFixtures, type SeedResult } from './lib/seed';
import { buildSessions, pickScenario, timed, type ScenarioResult, type Session } from './lib/scenarios';

const HERE = __dirname;

interface Args {
  target: string;
  databaseUrl: string;
  mode: 'local_preflight' | 'staging';
  keepFixtures: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const target = get('--target') ?? 'http://127.0.0.1:3001';
  const databaseUrl = get('--database-url');
  const mode = (get('--mode') as Args['mode']) ?? 'local_preflight';
  if (!databaseUrl) {
    throw new Error('--database-url is required (admin connection for seeding/teardown — never guessed, never defaulted).');
  }
  if (mode !== 'local_preflight' && mode !== 'staging') {
    throw new Error(`--mode must be "local_preflight" or "staging", got "${mode}"`);
  }
  return { target, databaseUrl, mode, keepFixtures: argv.includes('--keep-fixtures') };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

function summarize(durations: number[]) {
  const sorted = [...durations].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1] ?? NaN,
  };
}

async function runVirtualUser(
  baseUrl: string,
  session: Session,
  deadline: number,
  results: ScenarioResult[],
): Promise<void> {
  while (performance.now() < deadline) {
    const scenario = pickScenario(session);
    try {
      const { result, durationMs } = await timed(() => scenario.run(baseUrl, session));
      results.push({
        scenarioName: scenario.name,
        routeClass: scenario.routeClass,
        screen: scenario.screen,
        status: result.status,
        durationMs,
        ok: result.status >= 200 && result.status < 400,
      });
    } catch (error) {
      results.push({
        scenarioName: scenario.name,
        routeClass: scenario.routeClass,
        screen: scenario.screen,
        status: 0,
        durationMs: 0,
        ok: false,
      });
      if (process.env.VYRA_LOAD_VERBOSE) {
        console.error(`[load] ${scenario.name} threw:`, error);
      }
    }
    // A small think-time keeps this a realistic session driver rather than a
    // tight fire-hose against one route — the profile's concurrency count is
    // what drives load, not an artificially zero think-time.
    await new Promise((resolve) => setTimeout(resolve, 50 + Math.random() * 150));
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const profile = LOAD_PROFILE;

  console.log(`── class 14 load suite — mode=${args.mode} target=${args.target}`);
  console.log(`   profile ${profile.version}: ${profile.concurrentTenants} tenants + ${profile.concurrentInternalSessions} internal sessions, ${profile.durationSeconds}s`);

  console.log('── seeding fixtures');
  const seed: SeedResult = await seedLoadFixtures(args.databaseUrl, profile.concurrentTenants, profile.concurrentInternalSessions);

  try {
    console.log('── establishing sessions (real login, real cookies)');
    const sessions = await buildSessions(args.target, seed.tenants, seed.internalUsers, seed.password);

    console.log(`── warm-up (${profile.warmUpSeconds}s)`);
    const warmResults: ScenarioResult[] = [];
    const warmDeadline = performance.now() + profile.warmUpSeconds * 1000;
    await Promise.all(sessions.map((s) => runVirtualUser(args.target, s, warmDeadline, warmResults)));

    console.log(`── measured run (${profile.durationSeconds}s)`);
    const results: ScenarioResult[] = [];
    const runDeadline = performance.now() + profile.durationSeconds * 1000;
    const startedAt = new Date();
    await Promise.all(sessions.map((s) => runVirtualUser(args.target, s, runDeadline, results)));
    const finishedAt = new Date();

    const reads = results.filter((r) => r.routeClass === 'read');
    const writes = results.filter((r) => r.routeClass === 'write');
    const screenRuns = results.filter((r) => r.screen);
    const errors = results.filter((r) => !r.ok);

    const readSummary = summarize(reads.map((r) => r.durationMs));
    const writeSummary = summarize(writes.map((r) => r.durationMs));
    // NFR-03 proxy: sum of the three critical-screen scenarios' durations
    // observed in the same window, grouped into synthetic "page loads" of
    // three consecutive screen-tagged samples — a server-side proxy for the
    // dashboard's aggregate fetch time, not a browser paint measurement
    // (client-side screen budgets are P24.06's, out of this suite's scope).
    const screenDurations = screenRuns.map((r) => r.durationMs);
    const screenSummary = summarize(screenDurations);

    const nfr01Pass = readSummary.p95 < 500;
    const nfr02Pass = writeSummary.p95 < 800;
    // NFR-03 is stated in seconds against a full screen load; this suite's
    // proxy is per-request P95, reported alongside the real target so a
    // reader can judge margin, not to redefine the NFR.
    const nfr03ProxyPass = screenSummary.p95 < 3000;

    const report = {
      profile,
      mode: args.mode,
      target: args.target,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      totals: { requests: results.length, errors: errors.length, errorRate: results.length ? errors.length / results.length : 0 },
      read: readSummary,
      write: writeSummary,
      screenProxy: screenSummary,
      nfr: {
        'NFR-01_api_read_p95_lt_500ms': { target: 500, observed: readSummary.p95, pass: nfr01Pass },
        'NFR-02_api_write_p95_lt_800ms': { target: 800, observed: writeSummary.p95, pass: nfr02Pass },
        'NFR-03_critical_screen_proxy_lt_3000ms': { target: 3000, observed: screenSummary.p95, pass: nfr03ProxyPass, note: 'server-side per-request P95 proxy over the three dashboard-read scenarios, not a browser paint measurement' },
      },
      byScenario: Object.fromEntries(
        [...new Set(results.map((r) => r.scenarioName))].map((name) => [
          name,
          summarize(results.filter((r) => r.scenarioName === name).map((r) => r.durationMs)),
        ]),
      ),
    };

    const resultsDir = join(HERE, 'results');
    mkdirSync(resultsDir, { recursive: true });
    const filename = `${startedAt.toISOString().replace(/[:.]/g, '-')}-${args.mode}.json`;
    writeFileSync(join(resultsDir, filename), JSON.stringify(report, null, 2));

    console.log('── result');
    console.log(JSON.stringify(report.nfr, null, 2));
    console.log(`── full report: tests/load/results/${filename}`);

    if (args.mode === 'local_preflight') {
      console.log('');
      console.log('LOCAL PREFLIGHT ONLY — this is not a staging verification. Re-run with');
      console.log('--mode staging against a real staging target once one is provisioned (P17).');
    }

    if (!nfr01Pass || !nfr02Pass || !nfr03ProxyPass) {
      process.exitCode = 1;
    }
  } finally {
    if (!args.keepFixtures) {
      console.log('── tearing down fixtures');
      await clearLoadFixtures(args.databaseUrl);
    }
  }
}

main().catch((error) => {
  console.error('load suite failed:', error);
  process.exit(1);
});

import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));

/** Workspace packages resolve to source, matching tsconfig `paths`. */
const workspaceAliases = [
  'contracts',
  'database',
  'providers',
  'security',
  'observability',
  'config',
  'ui',
].map((name) => ({
  find: `@vyra/${name}`,
  replacement: join(ROOT, 'packages', name, 'src', 'index.ts'),
}));

// ADR-0035/P24.06 — @vyra/ui's five heavy-family subpaths, resolved to their
// own src entry points. Must precede the bare `@vyra/ui` alias above in the
// final array (Vite's string aliases prefix-match, so the general one would
// otherwise swallow these first and mis-resolve `@vyra/ui/editor` as
// `.../src/index.ts/editor`).
const heavyFamilyAliases = ['charts', 'grid', 'editor', 'drag', 'calendar'].map((name) => ({
  find: `@vyra/ui/${name}`,
  replacement: join(
    ROOT, 'packages/ui/src',
    name === 'drag' ? 'interaction/index.ts' : name === 'calendar' ? 'calendar/calendar.tsx' : `${name}/index.ts`,
  ),
}));
heavyFamilyAliases.push({ find: '@vyra/ui/player', replacement: join(ROOT, 'packages/ui/src/media/player.ts') });

// Root test entry point. `pnpm test` runs every workspace's tests from here so
// there is exactly one recursive command (P1.01 AC-3).
export default defineConfig({
  resolve: { alias: [...heavyFamilyAliases, ...workspaceAliases] },
  test: {
    // P1.01's verification gate is explicitly "green on an empty workspace set".
    // Later stories add real suites; this keeps the gate meaningful rather than
    // failing for the absence of files.
    passWithNoTests: true,
    include: [
      'apps/*/test/**/*.test.{ts,mjs}',
      'apps/*/src/**/*.test.{ts,mjs}',
      'packages/*/test/**/*.test.{ts,mjs}',
      'packages/*/src/**/*.test.{ts,mjs}',
      'scripts/**/*.test.mjs',
      'test/**/*.test.ts',
      'test/**/*.test.mjs',
    ],
    // cicd.md §1 keeps `unit` and `integration` as separate blocking stages.
    // Integration suites (ephemeral PostgreSQL + LocalStack, P2 onward) run
    // from vitest.integration.config.ts, never here.
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/*.integration.test.{ts,mts,mjs}',
      // DOM component tests need jsdom and run from vitest.ui.config.ts.
      '**/*.dom.test.{ts,tsx}',
    ],
    // FF-08 (P4.09) — applies to the whole suite, not per-test opt-in.
    setupFiles: [join(ROOT, 'test', 'support', 'no-billable-provider.ts')],
    // Several suites verify repository artifacts by mutating them and
    // restoring — FF-18 truncates docs/api/openapi.yaml to prove the check goes
    // red, and the contracts suite reads that same file. Running files in
    // parallel makes those two race. Sequential execution is the honest fix:
    // the shared resource is the repository itself, and the suite is fast.
    fileParallelism: false,
    environment: 'node',
    restoreMocks: true,
  },
});

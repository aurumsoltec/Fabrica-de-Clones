import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));

/**
 * Component suite for packages/ui (P18.07 onward).
 *
 * Separate from the node suite because these need a DOM. ADR-0028 removed
 * Storybook, so §23.6 verifies accessibility here instead: axe assertions,
 * keyboard traversal, reduced-motion and name/role/value snapshots.
 */
export default defineConfig({
  resolve: {
    alias: [
      { find: '@vyra/contracts', replacement: join(ROOT, 'packages/contracts/src/index.ts') },
      // ADR-0035/P24.06 — the five heavy-family subpaths, resolved to their
      // own src entry points, same as the main barrel below (real package
      // resolution would use package.json's "exports" map instead; Vitest's
      // alias list here has to name each one explicitly).
      { find: '@vyra/ui/charts', replacement: join(ROOT, 'packages/ui/src/charts/index.ts') },
      { find: '@vyra/ui/grid', replacement: join(ROOT, 'packages/ui/src/grid/index.ts') },
      { find: '@vyra/ui/editor', replacement: join(ROOT, 'packages/ui/src/editor/index.ts') },
      { find: '@vyra/ui/player', replacement: join(ROOT, 'packages/ui/src/media/player.ts') },
      { find: '@vyra/ui/drag', replacement: join(ROOT, 'packages/ui/src/interaction/index.ts') },
      { find: '@vyra/ui/calendar', replacement: join(ROOT, 'packages/ui/src/calendar/calendar.tsx') },
      { find: '@vyra/ui', replacement: join(ROOT, 'packages/ui/src/index.ts') },
    ],
  },
  // apps/web's own tsconfig sets "jsx": "preserve" (Next.js's own compiler
  // handles it downstream); esbuild has no "preserve" mode and silently
  // falls back to the classic transform for files under apps/web, which
  // then needs `React` in scope even though these files were written for
  // Next's automatic runtime. Forcing 'automatic' here matches what
  // packages/ui's tsconfig already declares directly, for every file this
  // config touches.
  esbuild: { jsx: 'automatic' },
  test: {
    passWithNoTests: true,
    include: [
      'packages/ui/test/**/*.dom.test.tsx',
      'packages/ui/test/**/*.dom.test.ts',
      // P15.21 — apps/web's own composed-screen accessibility suite, reusing
      // this same harness (support/axe.ts) rather than building a second one.
      'apps/web/test/**/*.dom.test.tsx',
      'apps/web/test/**/*.dom.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'jsdom',
    setupFiles: [join(ROOT, 'packages/ui/test/support/setup.ts')],
    restoreMocks: true,
    fileParallelism: false,
  },
});

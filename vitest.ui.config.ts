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
      { find: '@vyra/ui', replacement: join(ROOT, 'packages/ui/src/index.ts') },
    ],
  },
  test: {
    passWithNoTests: true,
    include: ['packages/ui/test/**/*.dom.test.tsx', 'packages/ui/test/**/*.dom.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'jsdom',
    setupFiles: [join(ROOT, 'packages/ui/test/support/setup.ts')],
    restoreMocks: true,
    fileParallelism: false,
  },
});

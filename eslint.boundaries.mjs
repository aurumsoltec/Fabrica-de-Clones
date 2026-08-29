/**
 * VYRA — architecture boundary rules for ESLint (P1.03).
 *
 * These encode architecture.md §4.1 and §4.2 so a violation fails `pnpm lint`
 * rather than becoming permanent debt. They are the editor-and-CI half of
 * FF-04; the graph-wide half (declared edges, cycles) is
 * scripts/fitness/ff-04-dependency-graph.mjs.
 *
 * The rules exist now, before the modules they constrain: adding boundary lint
 * after modules exist turns violations into debt that is never paid, which is
 * the stated reason epic P1 comes first.
 */

/** architecture.md §4.1 rule 3 — a domain layer imports contracts only. */
const DOMAIN_FORBIDDEN = [
  { group: ['aws-sdk', 'aws-sdk/*', '@aws-sdk/*'], message: 'architecture.md §4.1 rule 3: domain/ may not import aws-sdk.' },
  { group: ['drizzle-orm', 'drizzle-orm/*', 'pg', 'postgres'], message: 'architecture.md §4.1 rule 3: domain/ may not import the ORM or a database driver.' },
  { group: ['openai', 'openai/*', '@deepseek/*', '*heygen*', '*elevenlabs*', 'facebook-nodejs*', '*tiktok*'], message: 'architecture.md §4.1 rule 3: domain/ may not import a provider SDK. Go through packages/providers ports.' },
  { group: ['@vyra/providers', '@vyra/providers/*'], message: 'architecture.md §4.2: domain/ may not import packages/providers.' },
  { group: ['@vyra/database', '@vyra/database/*'], message: 'architecture.md §4.2: domain/ may not import packages/database.' },
  { group: ['@nestjs/*'], message: 'architecture.md §4.2: domain/ is framework-free.' },
  { group: ['**/infrastructure/**'], message: 'architecture.md §4.2: domain/ may not reach into infrastructure/.' },
  { group: ['**/application/**'], message: 'architecture.md §4.2: domain/ may not reach into application/.' },
];

/**
 * FF-14 — "Runtime credentials come from Secrets Manager" (P4.11 AC-2).
 *
 * `fitness-functions.md` FF-14: "ESLint bans `process.env.<PROVIDER>_API_KEY`
 * outside that resolver."
 *
 * Implemented with `no-restricted-syntax` over the member expression, so it
 * catches the read itself rather than a string mention. The resolver module is
 * the only exception, and it does not read `process.env` at all — its backend
 * is injected — so the exception is currently unused, which is the strongest
 * position to be in.
 */
const CREDENTIAL_ENV_SELECTOR = [
  'MemberExpression[object.object.name="process"][object.property.name="env"]' +
    '[property.name=/(_API_KEY|_SECRET|_TOKEN|_PRIVATE_KEY|_PASSWORD|_CREDENTIALS)$/]',
  'MemberExpression[object.object.name="process"][object.property.name="env"]' +
    '[property.value=/(_API_KEY|_SECRET|_TOKEN|_PRIVATE_KEY|_PASSWORD|_CREDENTIALS)$/]',
].join(', ');

const FF14_MESSAGE =
  'FF-14: a runtime credential may only be read through SecretResolver in ' +
  'packages/config/src/secrets.ts (ADR-0022). Reading it from process.env here ' +
  'bypasses Secrets Manager, rotation and redaction.';

/**
 * ADR-0009 / P7.02 AC-3 — the outbox relay is the only publisher.
 *
 * Application code writes a `domain_event` row (P7.01) inside its own
 * transaction; it never talks to the queue directly, which is what makes the
 * transactional-outbox guarantee hold. `packages/database/src/queue/**` (the
 * SQS-backed publisher, P7.03) and the relay module itself are the sole
 * exception.
 */
const QUEUE_SDK_FORBIDDEN = [
  {
    group: ['@aws-sdk/client-sqs', '@aws-sdk/client-sqs/*'],
    message:
      'ADR-0009 / P7.02 AC-3: application code may not publish to the queue directly — write a ' +
      'domain_event row (P7.01) inside your transaction and let the outbox relay publish it.',
  },
];

/** FF-21 / NFR-11 (P11.09) — no media path may touch local disk; stream in memory only. */
const FS_WRITE_FORBIDDEN = [
  {
    group: ['node:fs', 'fs'],
    message:
      'FF-21 / NFR-11: the media pipeline may not import node:fs — no local disk write path exists ' +
      'here (ADR-0016). Stream via AssetStream/StorageProvider.putStream instead.',
  },
  {
    group: ['node:fs/promises', 'fs/promises'],
    message:
      'FF-21 / NFR-11: the media pipeline may not import node:fs/promises — no local disk write path ' +
      'exists here (ADR-0016). Stream via AssetStream/StorageProvider.putStream instead.',
  },
];

/**
 * ADR-0035 — the five sanctioned toolkit libraries are consumed only inside
 * `packages/ui/src/`. The graph-wide half (naming the offending file across
 * the whole repo) is scripts/fitness/lib/toolkit-boundary.mjs; this is the
 * editor-and-CI-lint half, mirroring the FF-04 split above.
 */
const TOOLKIT_BOUNDARY = [
  {
    group: ['recharts', 'recharts/*'],
    message: 'ADR-0035: Recharts is consumed only through a packages/ui chart primitive (P19.01).',
  },
  {
    group: ['@tanstack/react-table', '@tanstack/react-table/*'],
    message: 'ADR-0035: TanStack Table is consumed only through a packages/ui data-grid primitive (P19.03).',
  },
  {
    group: ['@dnd-kit/core', '@dnd-kit/core/*', '@dnd-kit/sortable', '@dnd-kit/sortable/*', '@dnd-kit/utilities', '@dnd-kit/utilities/*'],
    message: 'ADR-0035: dnd-kit is consumed only through a packages/ui drag primitive (P19.08).',
  },
  {
    group: ['@tiptap/*'],
    message: 'ADR-0035: Tiptap is consumed only through the packages/ui script editor primitive (P19.07).',
  },
  {
    group: ['motion', 'motion/*'],
    message: 'ADR-0035: Motion for React is consumed only inside packages/ui motion primitives.',
  },
];

export default [
  // FF-20 — console.* is banned outside packages/observability (the only
  // place a log line is allowed to reach stdout directly); everywhere else
  // goes through the structured, redacting logger.
  {
    files: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
    ignores: ['packages/observability/src/**'],
    rules: {
      'no-console': 'error',
    },
  },

  // FF-21 / NFR-11 — no local disk write in the media pipeline (P11.09).
  {
    files: ['apps/worker-media/src/media/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: FS_WRITE_FORBIDDEN }],
    },
  },

  // ADR-0009 / P7.02 AC-3 — no direct queue publish outside the relay/queue module.
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    ignores: [
      'packages/database/src/queue/**',
      'packages/database/src/outbox-relay.ts',
      // The worker harness consumes from the queue (P7.04) — it never publishes.
      'packages/database/src/worker-harness.ts',
      '**/*.test.{ts,mjs}',
      '**/*.integration.test.{ts,mjs}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: QUEUE_SDK_FORBIDDEN }],
    },
  },

  // ADR-0035 — the toolkit boundary, everywhere except the wrapper itself
  // and packages/ui's own test suite (a test is not shipped runtime code —
  // same scoping as the packages/contracts zero-I/O rule below).
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    ignores: ['packages/ui/src/**', 'packages/ui/test/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: TOOLKIT_BOUNDARY }],
    },
  },

  // §4.2 — the domain layer is pure.
  {
    files: ['apps/api/src/modules/*/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: DOMAIN_FORBIDDEN }],
    },
  },

  // §4.2 — application/ imports domain and ports, never infrastructure.
  {
    files: ['apps/api/src/modules/*/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/infrastructure/**'],
              message: 'architecture.md §4.2: application/ may not import infrastructure/.',
            },
            {
              group: ['aws-sdk', 'aws-sdk/*', '@aws-sdk/*', 'drizzle-orm', 'drizzle-orm/*'],
              message:
                'architecture.md §4.1 rule 3: application/ reaches infrastructure through ports, not SDKs.',
            },
          ],
        },
      ],
    },
  },

  // §4.1 rule 2 — another module's internals are unreachable from anywhere.
  {
    files: ['apps/api/src/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../*/domain/*', '../*/domain/**', '../../*/domain/**'],
              message:
                "architecture.md §4.1 rule 2: import another module's published application service or listen for a domain event; its domain/ is internal.",
            },
            {
              group: [
                '../*/infrastructure/*',
                '../*/infrastructure/**',
                '../../*/infrastructure/**',
              ],
              message:
                "architecture.md §4.1 rule 2: another module's infrastructure/ is internal.",
            },
          ],
        },
      ],
    },
  },

  // FF-14 — credential-shaped environment reads, everywhere.
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}'],
    ignores: ['packages/config/src/secrets.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: CREDENTIAL_ENV_SELECTOR, message: FF14_MESSAGE },
      ],
    },
  },

  // §2.2 — packages/contracts is the zero-I/O root.
  //
  // Scoped to src/ only: the package's own architecture tests legitimately read
  // the repository from disk to assert these very rules, and a test is not
  // shipped runtime code.
  //
  // Node builtins are listed as exact `paths` rather than glob `patterns`,
  // because a bare pattern like `http` also matches the package's own
  // `./http/headers` module.
  {
    files: ['packages/contracts/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...[
              'fs',
              'fs/promises',
              'net',
              'http',
              'https',
              'dgram',
              'dns',
              'child_process',
              'worker_threads',
              'cluster',
              'tls',
            ].flatMap((name) => [name, `node:${name}`]),
          ].map((name) => ({
            name,
            message:
              'architecture.md §2.2: packages/contracts performs no I/O. Move this to the package that owns the side effect.',
          })),
          patterns: [
            {
              group: ['@vyra/*'],
              message:
                'architecture.md §2.2: packages/contracts depends on no sibling package — it is the root of the graph.',
            },
            {
              group: [
                'aws-sdk',
                '@aws-sdk/*',
                'drizzle-orm',
                'drizzle-orm/*',
                'pg',
                'postgres',
                '@nestjs/*',
                'express',
                'next',
                'axios',
                'node-fetch',
                'undici',
                'got',
              ],
              message:
                'architecture.md §2.2: packages/contracts is schemas only — no framework, no driver, no HTTP client.',
            },
          ],
        },
      ],
    },
  },
];

import { z } from 'zod';
import {
  appEnvironmentSchema,
  environmentScoped,
  providerModeSchema,
  type AppEnvironment,
} from './environment';

/**
 * The VYRA environment schema (P1.05 AC-1).
 *
 * Only keys that exist in wave 1 are declared. Later waves widen this schema in
 * the story that introduces the dependency — P2 adds the database URL's
 * consumers, P4 the provider surface, P4.11 the Secrets Manager resolver
 * (ADR-0022). Declaring an unused key early would be a placeholder, so it is
 * deliberately absent.
 */

/** Keys every process needs, in every environment. */
const baseShape = {
  APP_ENV: appEnvironmentSchema,

  /**
   * Reserved in wave 1 (AC-4). Allowed values are fixed now so P4 cannot widen
   * them silently. Defaults to `mock` everywhere; production must be explicit.
   */
  PROVIDER_MODE: providerModeSchema.default('mock'),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  /**
   * The running commit SHA, surfaced on the health endpoint so a deployed
   * artifact is always traceable to a commit (cicd.md §3).
   */
  COMMIT_SHA: z.string().min(7).default('unknown'),
} as const;

/** Keys a process that binds a port needs. */
const servedShape = {
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
} as const;

/** Keys only a long-running worker needs. */
const workerShape = {
  /**
   * Upper bound on graceful drain before the process exits (P1.09 AC-3).
   * Must stay below the orchestrator's SIGKILL grace period.
   */
  SHUTDOWN_DRAIN_TIMEOUT_MS: z.coerce.number().int().min(0).max(120_000).default(10_000),

  /**
   * Knowledge engine limits (P9) — `knowledge-engine.md` §5, FF-13. Every
   * number the ingestion pipeline uses comes from here, never a literal at a
   * call site. Declared on `workerShape` because only `apps/worker-ai` runs
   * the pipeline; `worker-media`/`worker-social` carry the keys unused, which
   * is harmless since every one defaults.
   */
  KNOWLEDGE_MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(50_000_000),
  KNOWLEDGE_MAX_SOURCES_PER_TENANT: z.coerce.number().int().positive().default(500),
  KNOWLEDGE_MAX_TOTAL_BYTES_PER_TENANT: z.coerce.number().int().positive().default(2_000_000_000),
  KNOWLEDGE_CHUNK_SIZE_TOKENS: z.coerce.number().int().positive().default(400),
  KNOWLEDGE_CHUNK_OVERLAP_TOKENS: z.coerce.number().int().nonnegative().default(40),
  /** FF-09 — a model identifier lives in configuration, never in code. */
  KNOWLEDGE_EMBEDDING_MODEL: z.string().min(1).default('mock-embedding-v1'),
  /**
   * `database-schema.md` §3.3 — `N` in `halfvec(N)`. Changing this requires the
   * expand/contract migration in `migrations.md` §4, never an in-place edit.
   * Defaults to the dimensionality `MockIntelligenceProvider.embed` produces,
   * so `PROVIDER_MODE=mock` round-trips through pgvector with no mismatch.
   */
  KNOWLEDGE_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(8),
  KNOWLEDGE_RETRIEVAL_DEFAULT_LIMIT: z.coerce.number().int().positive().max(100).default(8),
  /** P9.06 — the egress allowlist, `security-architecture.md` §8. */
  KNOWLEDGE_EGRESS_ALLOWED_SCHEMES: z.string().min(1).default('https,http'),
  KNOWLEDGE_EGRESS_ALLOWED_PORTS: z.string().min(1).default('443,80'),
  KNOWLEDGE_EGRESS_MAX_REDIRECTS: z.coerce.number().int().nonnegative().max(10).default(3),
  KNOWLEDGE_EGRESS_FETCH_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(10_000),
  /** P9.07 — archive/decompression bounds. */
  KNOWLEDGE_ARCHIVE_MAX_RATIO: z.coerce.number().positive().default(100),
  KNOWLEDGE_ARCHIVE_MAX_UNCOMPRESSED_BYTES: z.coerce.number().int().positive().default(200_000_000),
} as const;

/**
 * `DATABASE_URL` — first wired by P7.06, which is `apps/api`'s first route to
 * actually touch the database (the webhook intake). Environment-scoped
 * (NFR-12): a value must name the environment it belongs to, which is why
 * this is built per-environment rather than declared statically alongside
 * `baseShape`, unlike every other key here.
 *
 * Added to `workerConfigSchema` as **optional** by P9: `apps/worker-ai` is the
 * first worker to actually open a consume loop against the database
 * (`knowledge-ingest`), but `worker-media`/`worker-social` still don't at
 * boot — making the key required here would force them to supply an unused
 * value. `main.ts` treats its absence as a fail-fast boot error for the one
 * process that needs it, the same way a required key would, without making
 * it required for the other two.
 */
const apiConfigSchema = (environment: AppEnvironment) =>
  z.object({
    ...baseShape,
    ...servedShape,
    DATABASE_URL: environmentScopedResource(environment, 'DATABASE_URL'),
  });
const workerConfigSchema = (environment: AppEnvironment) =>
  z.object({
    ...baseShape,
    ...workerShape,
    DATABASE_URL: environmentScopedResource(environment, 'DATABASE_URL').optional(),
  });
const webConfigSchema = z.object({ ...baseShape, ...servedShape });

export type ApiConfig = z.infer<ReturnType<typeof apiConfigSchema>>;
export type WorkerConfig = z.infer<ReturnType<typeof workerConfigSchema>>;
export type WebConfig = z.infer<typeof webConfigSchema>;

/** Maps a process kind to the configuration shape it loads. */
export interface ConfigByKind {
  api: ApiConfig;
  worker: WorkerConfig;
  web: WebConfig;
}

export type ProcessKind = keyof ConfigByKind;

/**
 * Build the schema for a process kind.
 *
 * `environment` is needed up front because the NFR-12 scoping rules are
 * relative to it — the schema for staging is genuinely a different schema from
 * the schema for production, which is the mechanism, not an inconvenience.
 *
 * `APP_ENV` is narrowed to a literal so a process started with one environment
 * cannot parse another environment's configuration.
 */
export function buildConfigSchema<K extends ProcessKind>(
  kind: K,
  environment: AppEnvironment,
): z.ZodType<ConfigByKind[K]> {
  const pinned = { APP_ENV: z.literal(environment) };

  const schema =
    kind === 'worker'
      ? workerConfigSchema(environment).extend(pinned)
      : kind === 'web'
        ? webConfigSchema.extend(pinned)
        : apiConfigSchema(environment).extend(pinned);

  // The literal APP_ENV is a subtype of the union in ConfigByKind[K]; the cast
  // records that narrowing, which TypeScript cannot infer through the branch.
  return schema as unknown as z.ZodType<ConfigByKind[K]>;
}

/**
 * Schema fragment for an environment-scoped resource, exported so the story
 * that introduces a resource wires it in without re-deriving the NFR-12 rule.
 *
 * P2 uses this for `DATABASE_URL`, P16 for the S3 bucket, P17.06 for the queue
 * prefix, P4.11 for secret ARNs.
 */
export const environmentScopedResource = environmentScoped;

export { providerModeSchema, appEnvironmentSchema };

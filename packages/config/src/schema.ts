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

  /**
   * T11a/T11b (P8.05) and `apps/worker-media`'s own ingestion pipeline
   * (P11.06 AC-2) share this exact number — both sides must agree on when
   * the budget is exhausted, so it lives on `baseShape` rather than being
   * declared once per process kind.
   */
  INGESTION_RETRY_BUDGET: z.coerce.number().int().min(1).default(5),

  /**
   * P17.12 AC-2 — the per-environment CloudWatch metric namespace, created by
   * `infra/modules/observability` and surfaced here so P16.01 emits into an
   * already-provisioned namespace instead of choosing one itself. Overridden
   * per environment in `buildConfigSchema` below to match
   * `infra/modules/observability`'s `Vyra/<Env>` naming exactly.
   */
  METRIC_NAMESPACE: z.string().min(1).default('Vyra/Development'),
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

  /**
   * Voice/video generation (P11) — `provider-architecture.md` §5, §7,
   * `security-architecture.md` §6, FF-13. Only `apps/worker-media` runs this
   * pipeline; declared on `workerShape` the same way P9's `KNOWLEDGE_*` keys
   * are, harmless-unused for the other two workers.
   */
  MEDIA_RECONCILIATION_BATCH_LIMIT: z.coerce.number().int().positive().default(100),
  MEDIA_RECONCILIATION_STUCK_AFTER_MS: z.coerce.number().int().positive().default(1_800_000),
  MEDIA_PROVIDER_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

  /**
   * Intelligence engine (P10) — `intelligence-engine.md` §3, §4, FF-13. Every
   * number the context builder and router use comes from here, never a
   * literal at a call site.
   */
  INTELLIGENCE_DEFAULT_QUALITY_PROFILE: z.string().min(1).default('standard'),
  /** P10.01 AC-5 — the data-region size ceiling; truncation past it is recorded, not silent. */
  INTELLIGENCE_CONTEXT_MAX_CHARS: z.coerce.number().int().positive().default(40_000),
  /** P10.07 — ISO 4217, the provider-cost ledger's recording currency. */
  INTELLIGENCE_COST_CURRENCY: z.string().length(3).default('USD'),
  /** P10.05 — voiceover pacing used to derive `script.estimated_duration_seconds` from word count. */
  SCRIPT_WORDS_PER_MINUTE: z.coerce.number().int().positive().default(150),

  /**
   * Social publishing (P13) — `social-publishing.md` §2.2, §4, ADR-0010,
   * FF-13. Only `apps/worker-social` runs the dispatcher/reconciler; declared
   * on `workerShape` the same way P9's/P11's own worker-scoped keys are,
   * harmless-unused for the other two workers.
   */
  /** ADR-0010 AC-1 — "the cadence is configuration, with one minute as the documented value." */
  SOCIAL_DISPATCHER_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
  SOCIAL_DISPATCHER_CLAIM_LIMIT: z.coerce.number().int().positive().default(50),
  /** P13.03 AC-1 — "the refresh window is configuration": how far ahead of `token_expires_at` a refresh is attempted. */
  SOCIAL_TOKEN_REFRESH_WINDOW_MS: z.coerce.number().int().positive().default(24 * 60 * 60 * 1000),
  SOCIAL_REFRESH_BATCH_LIMIT: z.coerce.number().int().positive().default(100),
  /** P13.04 AC-3, ASM-MT01 — Meta's documented Instagram ceiling; never a literal in the adapter. */
  SOCIAL_INSTAGRAM_DAILY_POST_LIMIT: z.coerce.number().int().positive().default(100),
  /** P13.04 AC-3, P13.08 AC-4 — TikTok's documented unaudited-app ceiling. */
  SOCIAL_TIKTOK_UNAUDITED_DAILY_USER_LIMIT: z.coerce.number().int().positive().default(5),
  /** GATE-TT01 — the TikTok app audit is a launch gate, not resolved by this codebase; false until operations confirms it. */
  SOCIAL_TIKTOK_AUDITED: z.coerce.boolean().default(false),
  /** GATE-TT02 — the AIGC disclosure wire mapping is unresolved; false blocks AI-generated TikTok publication rather than guessing a field name. */
  SOCIAL_TIKTOK_AIGC_FIELD_RESOLVED: z.coerce.boolean().default(false),

  /**
   * Performance collection (P14) — `performance.md` §3. `apps/worker-social`
   * runs the metric collector loop alongside the dispatcher/reconciler.
   */
  /**
   * P14.02 AC-2 — "the window set is configuration and can be changed
   * without a code change": `label:offsetMs` pairs, comma-separated, parsed
   * by `parsePerformanceWindows` (mirrors `SOCIAL_OAUTH_SCOPES_*`'s
   * comma-separated shape). Default is `performance.md` §3's four windows.
   */
  PERFORMANCE_COLLECTION_WINDOWS: z
    .string()
    .min(1)
    .default('1h:3600000,24h:86400000,7d:604800000,30d:2592000000'),
  /** P14.05 AC-2 — how long past a window's due time collection keeps retrying before the window is a permanent gap. */
  PERFORMANCE_COLLECTION_RETRY_BUDGET_MS: z.coerce.number().int().positive().default(6 * 60 * 60 * 1000),
  PERFORMANCE_COLLECTOR_BATCH_LIMIT: z.coerce.number().int().positive().default(100),
} as const;

/**
 * Keys `apps/api` needs from P3 onward — identity is the first module to
 * require a live database connection and the authentication hardening
 * thresholds `security-architecture.md` §1 requires to be configuration, not
 * literals (P3.01 AC-1, P3.01 AC-4, P3.04 AC-1, P3.04 AC-2).
 *
 * `DATABASE_URL` was anticipated by P2 (`environmentScopedResource`'s comment:
 * "P2 uses this for DATABASE_URL") but no process consumed it until now — the
 * `identity` module is the first to open a real connection.
 */
const authShape = {
  DATABASE_URL: z.string().min(1),

  // Argon2id — security-architecture.md §1. VYRA's adopted floor is
  // m=47104 (46 MiB), t=1, p=1; OWASP's alternative floor is m=19456, t=2, p=1.
  ARGON2_MEMORY_COST_KIB: z.coerce.number().int().min(19_456).default(47_104),
  ARGON2_TIME_COST: z.coerce.number().int().min(1).default(1),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(1),

  // Password policy — P3.01 AC-4.
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).default(12),
  PASSWORD_MAX_LENGTH: z.coerce.number().int().min(8).default(128),
  PASSWORD_REQUIRE_SYMBOL: z.coerce.boolean().default(true),
  PASSWORD_REQUIRE_MIXED_CASE: z.coerce.boolean().default(true),
  PASSWORD_REQUIRE_DIGIT: z.coerce.boolean().default(true),

  // Session lifetime — ADR-0005, security-architecture.md §1: "Absolute
  // session lifetime and idle timeout are configuration; both enforced."
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(1).default(30),
  SESSION_ABSOLUTE_TIMEOUT_MINUTES: z.coerce.number().int().min(1).default(720),

  // Brute-force lockout — security-architecture.md §1.2, P3.04 AC-1.
  AUTH_LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  AUTH_LOCKOUT_DURATION_MINUTES: z.coerce.number().int().min(1).default(15),

  // Rate limiting — api-contracts.md §8: "per IP + per account, with
  // lockout." ADR-0026 excludes Redis, so these gate an in-process limiter.
  AUTH_RATE_LIMIT_IP_WINDOW_SECONDS: z.coerce.number().int().min(1).default(60),
  AUTH_RATE_LIMIT_IP_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(20),
  AUTH_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: z.coerce.number().int().min(1).default(60),
  AUTH_RATE_LIMIT_ACCOUNT_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),

  // TOTP — security-architecture.md §1.1 (RFC 6238).
  TOTP_STEP_SECONDS: z.coerce.number().int().min(15).default(30),
  TOTP_WINDOW_STEPS: z.coerce.number().int().min(0).max(2).default(1),
  TOTP_DIGITS: z.coerce.number().int().min(6).max(8).default(6),

  // workflow engine (P8.04, P8.05, P8.07) — FF-13: configuration, never a
  // literal in `packages/providers` or `modules/workflow`.
  MAX_SCRIPT_REVISIONS: z.coerce.number().int().min(1).default(5),
  CONTENT_ITEM_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  // OQ-PX-02/ASM-P22-02 — the runtime-estimate speaking pace (P22.02). 150
  // wpm is a documented, commonly-cited average spoken-narration pace, not
  // an architectural constant — it is this one env var, never a literal in
  // `packages/ui` or `modules/content`.
  SCRIPT_WORDS_PER_MINUTE: z.coerce.number().int().min(1).default(150),

  // media access (P11.07) — security-architecture.md §6: "Signed URL TTL is
  // configuration, measured in minutes."
  MEDIA_SIGNED_URL_TTL_MINUTES: z.coerce.number().int().positive().max(1_440).default(15),

  // social OAuth (P13.02 AC-4) — "the scope set is resolved from
  // configuration, not hardcoded; the exact Meta scope names remain
  // GATE-MT02 and are not invented here." Comma-separated; empty until an
  // operator supplies the confirmed scope list for each platform.
  SOCIAL_OAUTH_SCOPES_INSTAGRAM: z.string().default(''),
  SOCIAL_OAUTH_SCOPES_FACEBOOK: z.string().default(''),
  SOCIAL_OAUTH_SCOPES_TIKTOK: z.string().default(''),
  /** P13.02 AC-1 — how long a `state` value remains valid between OAuth start and callback. */
  SOCIAL_OAUTH_STATE_MAX_AGE_MS: z.coerce.number().int().positive().default(10 * 60 * 1000),
} as const;

/**
 * `DATABASE_URL` is environment-scoped (NFR-12): a value must name the
 * environment it belongs to, which is why this is built per-environment
 * rather than declared statically alongside `baseShape`/`authShape`, unlike
 * every other key here. First required by P3's `identity` module; P7.06's
 * webhook intake is the second consumer, and neither needs a schema of its
 * own — both open the same `apps/api` database connection.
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
    ...authShape,
    DATABASE_URL: environmentScopedResource(environment, 'DATABASE_URL'),
  });
const workerConfigSchema = (environment: AppEnvironment) =>
  z.object({
    ...baseShape,
    ...workerShape,
    DATABASE_URL: environmentScopedResource(environment, 'DATABASE_URL').optional(),
  });
/**
 * `apps/web` (P15 onward) is a pure HTTP client of `apps/api` — it holds no
 * database connection and imports neither `@vyra/contracts` nor
 * `@vyra/security` (the `allowedDependencies` fitness function enforces
 * this). Every session/RBAC decision it renders is re-fetched from the real
 * `apps/api` on the request path (security-architecture.md: "the web tier
 * never trusts client routing"), so it needs the API's base URL to reach it
 * server-to-server. Not environment-scoped like `DATABASE_URL`: this is a
 * same-VPC service URL, not a credential-bearing resource identifier.
 */
const webShape = {
  API_INTERNAL_URL: z.string().url().default('http://localhost:3000'),
} as const;

const webConfigSchema = z.object({ ...baseShape, ...servedShape, ...webShape });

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
  const pinned = {
    APP_ENV: z.literal(environment),
    // Matches infra/modules/observability's `local.metric_namespace` exactly
    // (Terraform's `title()` on the same three literal values).
    METRIC_NAMESPACE: z
      .string()
      .min(1)
      .default(`Vyra/${environment.charAt(0).toUpperCase()}${environment.slice(1)}`),
  };

  const schema =
    kind === 'worker'
      ? workerConfigSchema(environment).extend(pinned)
      : kind === 'web'
        ? webConfigSchema.extend(pinned)
        : // `api` — DATABASE_URL is NFR-12 environment-scoped (P3): a
          // development process cannot be pointed at a staging/production URL.
          apiConfigSchema(environment).extend(pinned);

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

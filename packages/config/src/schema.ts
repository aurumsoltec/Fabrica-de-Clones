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
  INGESTION_RETRY_BUDGET: z.coerce.number().int().min(1).default(5),
  CONTENT_ITEM_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
} as const;

/**
 * `DATABASE_URL` is environment-scoped (NFR-12): a value must name the
 * environment it belongs to, which is why this is built per-environment
 * rather than declared statically alongside `baseShape`/`authShape`, unlike
 * every other key here. First required by P3's `identity` module; P7.06's
 * webhook intake is the second consumer, and neither needs a schema of its
 * own — both open the same `apps/api` database connection.
 *
 * Not yet added to `workerConfigSchema`: no worker process connects to the
 * database at boot yet (`P7.04`'s harness is a library called by a future
 * handler, not wired into `main.ts`), and requiring an unused key would be a
 * placeholder — the story that first wires a worker's consume loop adds it
 * there.
 */
const apiConfigSchema = (environment: AppEnvironment) =>
  z.object({
    ...baseShape,
    ...servedShape,
    ...authShape,
    DATABASE_URL: environmentScopedResource(environment, 'DATABASE_URL'),
  });
const workerConfigSchema = z.object({ ...baseShape, ...workerShape });
const webConfigSchema = z.object({ ...baseShape, ...servedShape });

export type ApiConfig = z.infer<ReturnType<typeof apiConfigSchema>>;
export type WorkerConfig = z.infer<typeof workerConfigSchema>;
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
      ? workerConfigSchema.extend(pinned)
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

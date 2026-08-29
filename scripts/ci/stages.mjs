/**
 * The CI pipeline stages of `cicd.md` §1, in their documented order.
 *
 * This is the single definition. `scripts/ci/run-pipeline.mjs` executes
 * stages 1-8 (every stage that needs no live environment) and
 * `test/ci/pipeline.test.mjs` asserts the GitHub Actions workflow matches
 * this list, so the runnable pipeline and the committed workflow cannot
 * drift.
 *
 * P1.06 wired stages 1-5. P17.09/P17.10/P17.11 add 6-10: stages 9 (`deploy`)
 * and 10 (`smoke`) are environment-gated per `cicd.md` §5 — unlike 1-8 they
 * run conditionally (development on any push, staging on merge to `main`,
 * production only on manual dispatch) rather than unconditionally on every
 * push/PR, which is why their jobs in `.github/workflows/ci.yml` carry an
 * `if:` a reader of stages 1-8 would not expect.
 */

export const STAGES = [
  {
    order: 1,
    id: 'lint',
    title: 'ESLint + import-boundary rules (FF-01..FF-04)',
    script: 'lint',
    failsOn: 'any error',
  },
  {
    order: 2,
    id: 'typecheck',
    title: 'tsc --noEmit across the workspace',
    script: 'typecheck',
    failsOn: 'any error',
  },
  {
    order: 3,
    id: 'unit',
    title: 'domain, state machine, ledger, validators',
    script: 'test:all',
    failsOn: 'failure or coverage below threshold on domain packages',
  },
  {
    order: 4,
    id: 'integration',
    title: 'ephemeral PostgreSQL + LocalStack; RLS, migrations, queues, idempotency, webhook replay',
    script: 'test:integration',
    failsOn: 'failure',
  },
  {
    order: 5,
    id: 'security-static',
    title: 'dependency audit, secret scan, SAST, fitness functions',
    script: 'fitness',
    failsOn: 'any finding at or above the configured severity',
  },
  {
    order: 6,
    id: 'build',
    title: 'app builds',
    script: 'build',
    failsOn: 'failure',
  },
  {
    order: 7,
    id: 'container-build',
    title: 'images tagged <service>:<commit-sha> pushed to ECR',
    script: 'container:build',
    failsOn: 'failure',
  },
  {
    order: 8,
    id: 'migration-validation',
    title: 'forward migration on a restored staging snapshot + destructive-change detection',
    script: 'migrate:validate',
    failsOn: 'any unguarded destructive change',
  },
  {
    order: 9,
    id: 'deploy',
    title: 'environment-targeted rollout',
    script: 'deploy',
    failsOn: 'health check failure',
    environmentGated: true,
  },
  {
    order: 10,
    id: 'smoke',
    title: 'post-deploy critical-path checks',
    script: 'smoke',
    failsOn: 'failure triggers rollback',
    environmentGated: true,
  },
];

/**
 * cicd.md §2 — "PROVIDER_MODE=mock is forced in CI. No job may hold live
 * HeyGen, ElevenLabs, LLM, Meta or TikTok credentials."
 *
 * This is the FF-08 precondition asserted by P1.06 AC-5.
 */
export const CI_ENVIRONMENT = Object.freeze({
  APP_ENV: 'development',
  PROVIDER_MODE: 'mock',
  CI: 'true',
});

/** Credential-shaped names no CI job may reference (AC-5, cicd.md §2). */
export const FORBIDDEN_CI_SECRET_PATTERNS = [
  /HEYGEN[_A-Z]*(KEY|TOKEN|SECRET)/i,
  /ELEVENLABS[_A-Z]*(KEY|TOKEN|SECRET)/i,
  /OPENAI[_A-Z]*(KEY|TOKEN|SECRET)/i,
  /DEEPSEEK[_A-Z]*(KEY|TOKEN|SECRET)/i,
  /\bMETA[_A-Z]*(KEY|TOKEN|SECRET)/i,
  /TIKTOK[_A-Z]*(KEY|TOKEN|SECRET)/i,
  /AWS_SECRET_ACCESS_KEY/i,
  /AWS_ACCESS_KEY_ID/i,
];

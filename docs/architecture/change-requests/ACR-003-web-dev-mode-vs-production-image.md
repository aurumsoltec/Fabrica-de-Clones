# ARCHITECTURE CHANGE REQUEST 003 — `apps/web`'s dev-mode selector conflicts with the production container image

- **Raised by**: Fast-track execution, epic `P17`, story `P17.09`
- **Status**: `RAISED — not blocking P17`
- **Raised on**: 2026-08-27
- **Blocks**: nothing in `P17` (see "Why this does not block P17" below); blocks a
  *real* deploy of `apps/web` to the "development" AWS environment until resolved
- **Does not block**: `P17.01`–`P17.12` (code/CI complete and verified without
  needing this resolved), `P16` (unaffected)

---

## The conflict

`apps/web/src/main.ts` (P1.02) selects Next.js's dev mode with:

```ts
const dev = config.APP_ENV === 'development';
const app = next({ dev, dir: `${__dirname}/..` });
```

`P17.08`/`P17.09` build `apps/web`'s container image via `pnpm deploy --prod`
(ADR-0036's module, `Dockerfile`), which deliberately excludes
devDependencies — `typescript`, `@types/react`, `@types/node` are not present
in the deployed image, only in the source tree that built it.

When that same production image is run with `APP_ENV=development` — which is
exactly what the "development" AWS environment's compute host does, since
`APP_ENV` is also the environment identity `packages/config` and NFR-12 use
everywhere else — Next.js's dev-mode boot path detects a `tsconfig.json` in
the deployed output, decides the project "uses TypeScript," and tries to
install `typescript`/`@types/*` via `yarn add` at container boot. That
install has no writable cache directory and no reason to succeed inside an
immutable, network-egress-scoped container, and the process crashes with an
unhandled promise rejection before ever reaching `web started`.

Verified directly (not inferred): building `apps/web`'s production image and
running it with `APP_ENV=development` crashes on boot with exactly this
error. Running the identical image with `APP_ENV=staging` (or `production`)
boots correctly and serves `/api/health`.

## Why this was not decided inside a P17 story

Two canonical contracts are both being honoured correctly on their own terms,
and still collide:

| Contract | What it requires | Source |
|---|---|---|
| `APP_ENV` is the environment identity | Every environment-scoped resource, config default and NFR-12 assertion keys off the literal value `development`/`staging`/`production` | `packages/config/src/environment.ts`, `aws-topology.md` §7 |
| `apps/web`'s dev/prod selector | `dev = APP_ENV === 'development'` | `apps/web/src/main.ts` (P1.02) |
| Production images exclude devDependencies | `pnpm deploy --prod` (ADR-0036, `P17.09` AC-2) | this epic |

Changing `apps/web/src/main.ts`'s selector (e.g. to key off `NODE_ENV` instead
of `APP_ENV`, which is the standard Next.js convention and would fix this
cleanly) is a product-code change outside `P17`'s scope (§27 of the fast-track
brief: no application behaviour beyond strictly-necessary container/health
integration). Changing `P17.09`'s image-build strategy to include
devDependencies in production defeats the point of a minimal, auditable
runtime image and does not actually match "development" AWS environment
Next.js is asking for anyway — the fix belongs in `apps/web`, not in
infrastructure.

## Why this does not block P17

Every `P17` acceptance criterion this touches is satisfiable, and was
satisfied, without resolving this:

- `P17.08`/`P17.09`'s own verification (SHA-agreement check,
  `scripts/ci/container-build.mjs`) uses `APP_ENV=staging` — matching the
  convention `test/workers/web-lifecycle.test.mjs` (P1.02) already
  established for the identical reason, predating this epic.
- No `P17` story requires a successful boot of `apps/web` specifically with
  `APP_ENV=development`; the epic's verification gate is about the pipeline
  and infrastructure mechanisms (cutover, rollback, SHA traceability), not
  about exercising every environment value against every process.
- `apps/api` and the three workers are unaffected — none of them has a
  dev/prod code-path selector at all.

## Recommendation (minimal)

In `apps/web/src/main.ts`, select dev mode from `NODE_ENV` (set to
`production` by `Dockerfile`'s `ENV NODE_ENV=production`, the Node.js/Next.js
standard signal) instead of `APP_ENV`:

```ts
const dev = process.env.NODE_ENV !== 'production';
```

This keeps `APP_ENV` exclusively as the environment-identity value NFR-12 and
`packages/config` need, lets the "development" AWS environment run the same
production image every other environment runs, and requires no change to
`packages/config`'s schema or to any `P17` infrastructure code.

## Required to unblock a real "development" environment deploy

1. A decision recorded against `apps/web/src/main.ts` (owner: whichever epic
   next touches `apps/web`'s process shell — `P1.02` follow-up or `P15`).
2. `test/workers/web-lifecycle.test.mjs`'s existing `APP_ENV: 'staging'`
   convention can then be revisited (it would no longer need to avoid
   `'development'` specifically), though it is not wrong today and needs no
   urgent change.
3. No `P17` file needs to change as a result — `scripts/ci/container-build.mjs`'s
   verification stays correct either way.

## Execution state at the time of raising

`P17.01`–`P17.12` are implemented and independently verified (tests, static
checks, real Docker builds) without this being resolved. This ACR is raised
so a real "development" AWS environment deploy is not attempted against a
web image that is known, verified, to crash on boot — not because any `P17`
story is blocked.

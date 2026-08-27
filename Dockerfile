# P17.08/P17.09 — one parameterised Dockerfile for all five architecture.md
# §2.1 processes, selected by `--build-arg APP=<api|web|worker-ai|worker-media|worker-social>`.
# Avoids five near-identical Dockerfiles drifting from each other.
#
# `pnpm deploy` (not a manual node_modules copy) resolves this workspace's
# `workspace:*` dependencies into a self-contained, production-only
# directory for exactly one app — the standard pnpm mechanism for this,
# rather than a hand-rolled prune step that silently drifts from the
# lockfile.
#
# Node/pnpm versions match package.json "engines" exactly (ADR-0002).

FROM node:22.23.2-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /workspace

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker-ai/package.json apps/worker-ai/package.json
COPY apps/worker-media/package.json apps/worker-media/package.json
COPY apps/worker-social/package.json apps/worker-social/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/observability/package.json packages/observability/package.json
COPY packages/providers/package.json packages/providers/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
ARG APP
COPY . .
COPY --from=deps /workspace/node_modules ./node_modules
RUN pnpm --filter "@vyra/${APP}..." build
RUN pnpm --filter "@vyra/${APP}" deploy --prod /out

FROM node:22.23.2-slim AS runtime
ARG APP
ENV NODE_ENV=production
# NFR-11 — stateless: no writable volume is declared, nothing here persists
# across a container replacement.
RUN useradd --system --uid 10001 vyra
WORKDIR /app
COPY --from=build --chown=vyra:vyra /out/ ./
USER vyra
LABEL org.opencontainers.image.title="vyra-${APP}"
CMD ["node", "dist/main.js"]

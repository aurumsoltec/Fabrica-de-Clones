import 'reflect-metadata';
import { json, urlencoded } from 'express';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { loadConfigOrExit, SecretResolver } from '@vyra/config';
import { createDatabase, queue, type VyraDatabase } from '@vyra/database';
import { createLogger, type Logger } from '@vyra/observability';
import { MOCK_PORTS, type AvatarProvider, type StorageProvider, type VideoProvider, type VoiceProvider } from '@vyra/providers';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { resolveIdentitySecrets } from './modules/identity/infrastructure/secrets';
import { MockSocialOAuthTransport } from './modules/social-connections/infrastructure/mock-oauth-transport';
import { resolveSocialConnectionsSecrets, scopesByPlatformFrom } from './modules/social-connections/infrastructure/secrets';
import type { SocialOAuthTransport } from './modules/social-connections/domain/ports';

/** NG4 — no live OAuth transport exists yet; the exchange is a browser-driven flow the Portal (P15) owns. */
function resolveSocialOAuthTransport(providerMode: 'mock' | 'live'): SocialOAuthTransport {
  if (providerMode === 'live') {
    throw new Error('PROVIDER_MODE=live has no OAuth transport yet (P13, NG4). Refusing to fall back to mock silently.');
  }
  return new MockSocialOAuthTransport();
}

/**
 * GATE-HG02 / GATE-EL01 — no live HeyGen/ElevenLabs adapter exists yet
 * (`provider-architecture.md` §3.2, §4.1; those are P11's job once the
 * respective contracts are confirmed). `PROVIDER_MODE=mock` is refused no
 * differently here than anywhere else, but `live` fails fast rather than
 * silently falling back to a mock — the same "no silent fallback" rule
 * `resolveProviderModes` already enforces for credentials.
 */
function resolveGovernanceProviders(providerMode: 'mock' | 'live'): {
  avatarProvider: AvatarProvider;
  voiceProvider: VoiceProvider;
} {
  if (providerMode === 'live') {
    throw new Error(
      'PROVIDER_MODE=live has no HeyGen/ElevenLabs adapter yet (GATE-HG02, GATE-EL01; P11 ships them). ' +
        'Refusing to fall back to mock silently.',
    );
  }
  return { avatarProvider: MOCK_PORTS.avatar(), voiceProvider: MOCK_PORTS.voice() };
}

/** ADR-0016 — no live S3/CloudFront adapter exists yet; P11 ships it against mocks only. */
function resolveStorageProvider(providerMode: 'mock' | 'live'): StorageProvider {
  if (providerMode === 'live') {
    throw new Error('PROVIDER_MODE=live has no storage adapter yet (P11). Refusing to fall back to mock silently.');
  }
  return MOCK_PORTS.storage();
}

/** ADR-0036 / GATE-HG02 — no real HeyGen video adapter exists yet; `POST /studio/generation-attempts/{id}/reconcile`'s poll-only reconciler runs against the mock only. */
function resolveVideoProvider(providerMode: 'mock' | 'live'): VideoProvider {
  if (providerMode === 'live') {
    throw new Error('PROVIDER_MODE=live has no video adapter yet (GATE-HG02). Refusing to fall back to mock silently.');
  }
  return MOCK_PORTS.video();
}

/**
 * apps/api — NestJS modular HTTP API (architecture.md §2.1, ADR-0004).
 *
 * Command/query entry point; owns transactions. Wave 1 shipped the process,
 * the module layout and the request pipeline with no domain module (epic P1
 * NG4). P3 adds the first one: `identity` needs a live `VyraDatabase`
 * (`database-schema.md` §2, role `vyra_app` — never the migrator, never a
 * superuser) and two resolved secrets (CSRF signing key, MFA encryption key),
 * both constructed once here, before the framework is touched, alongside
 * configuration itself.
 */

export interface ApiHandle {
  readonly app: INestApplication;
  readonly port: number;
  readonly shutdown: (signal: string) => Promise<number>;
}

export interface StartApiOptions {
  installSignalHandlers?: boolean;
  onExit?: (code: number) => void;
  /** Bind an ephemeral port. Used by tests. */
  port?: number;
  logger?: Logger;
}

export async function startApi(options: StartApiOptions = {}): Promise<ApiHandle> {
  // Configuration is parsed once, before the framework is touched, so a missing
  // key exits non-zero *before a port is bound* (AC-1, EX-P1-04).
  const config = loadConfigOrExit({ kind: 'api' });

  const logger =
    options.logger ??
    createLogger({ service: 'api', level: config.LOG_LEVEL, commitSha: config.COMMIT_SHA });

  // vyra_app only — RLS then applies to every statement this process issues
  // (database-schema.md §2). Not connected yet: `pg.Pool` is lazy, so a
  // misconfigured or unreachable DATABASE_URL surfaces on the first real
  // query, not here.
  const database: VyraDatabase = createDatabase({ url: config.DATABASE_URL, role: 'vyra_app' });

  // ADR-0022 — never a literal, never a direct process.env read (FF-14). No
  // live Secrets Manager backend exists yet (P17); every environment resolves
  // in `mock` mode until that lands, matching PROVIDER_MODE's own default.
  const secretResolver = new SecretResolver({ environment: config.APP_ENV, mode: 'mock' });
  const identitySecrets = await resolveIdentitySecrets(secretResolver);
  const socialConnectionsSecrets = await resolveSocialConnectionsSecrets(secretResolver);
  const { avatarProvider, voiceProvider } = resolveGovernanceProviders(config.PROVIDER_MODE);
  // GATE-HG02/GATE-EL01 apply here too — same "no silent live fallback" rule.
  const storageProvider = resolveStorageProvider(config.PROVIDER_MODE);
  const videoProvider = resolveVideoProvider(config.PROVIDER_MODE);
  const socialOAuthTransport = resolveSocialOAuthTransport(config.PROVIDER_MODE);

  const app = await NestFactory.create(
    AppModule.register({
      commitSha: config.COMMIT_SHA,
      metricNamespace: config.METRIC_NAMESPACE,
      identity: { database, config, secrets: identitySecrets },
      governance: { database, avatarProvider, voiceProvider },
      content: { database, scriptWordsPerMinute: config.SCRIPT_WORDS_PER_MINUTE, maxScriptRevisions: config.MAX_SCRIPT_REVISIONS },
      calendar: { database },
      socialConnections: {
        database,
        transport: socialOAuthTransport,
        config: {
          tokenEncryptionKey: socialConnectionsSecrets.tokenEncryptionKey,
          oauthStateSigningKey: socialConnectionsSecrets.oauthStateSigningKey,
          oauthStateMaxAgeMs: config.SOCIAL_OAUTH_STATE_MAX_AGE_MS,
          scopesByPlatform: scopesByPlatformFrom(config),
        },
      },
      performance: { database },
      notifications: { database },
      commercial: { database, providerMode: config.PROVIDER_MODE },
      knowledge: {
        database,
        storageProvider,
        uploadTtlSeconds: config.MEDIA_SIGNED_URL_TTL_MINUTES * 60,
      },
      workflow: {
        catalog: {
          maxScriptRevisions: config.MAX_SCRIPT_REVISIONS,
          ingestionRetryBudget: config.INGESTION_RETRY_BUDGET,
          retentionDays: config.CONTENT_ITEM_RETENTION_DAYS,
        },
        storageProvider,
        signedUrlTtlSeconds: config.MEDIA_SIGNED_URL_TTL_MINUTES * 60,
        // ADR-0036 — `queue.createSqsClient()`'s own resolution: `VYRA_QUEUE_ENDPOINT`
        // (LocalStack/dev) when set, real AWS SQS resolution otherwise. Never
        // called eagerly at boot — a request-time SQS failure surfaces as
        // `available: false` on the one route that reads it.
        sqsClient: queue.createSqsClient(),
        videoProvider,
      },
      database,
    }),
    {
      // Nest's own logger would emit unstructured text alongside our JSON lines.
      logger: false,
      // Disabled so the raw body can be captured below (P7.06 AC-1): a
      // webhook signature must be verified against the exact bytes received,
      // and Nest's default body parser discards them once parsed.
      bodyParser: false,
    },
  );

  // A `verify` hook rather than a path-scoped raw parser ahead of the global
  // one: two body-parser middlewares racing to consume the same request
  // stream is exactly the kind of ordering bug a `verify` hook sidesteps —
  // every route still gets its usual parsed `req.body`, and the webhook
  // route additionally gets `req.rawBody`, the untouched bytes.
  app.use(
    json({
      verify: (request, _response, buffer) => {
        (request as { rawBody?: Buffer }).rawBody = buffer;
      },
    }),
  );
  app.use(urlencoded({ extended: true }));

  // AC-3 — one renderer for every failure, bound globally so no handler can
  // return an ad-hoc error shape.
  app.useGlobalFilters(new ProblemDetailsFilter(logger));

  // NFR-11 / AC-6: nothing is written to local disk, so no static asset or
  // upload directory is configured here.
  //
  // `app.enableShutdownHooks()` is deliberately NOT called. It registers its own
  // SIGTERM/SIGINT listeners that call `app.close()`, which would make Nest a
  // second owner of a lifecycle this function already owns: two listeners per
  // signal, two `app.close()` calls, and no single place deciding the exit code.
  // Module `onModuleDestroy` / `onApplicationShutdown` hooks still run, because
  // they are triggered by `app.close()` itself rather than by the signal
  // listeners that `enableShutdownHooks` adds.

  const port = options.port ?? config.PORT;
  await app.listen(port, config.HOST);

  const url = await app.getUrl();
  const boundPort = Number(new URL(url.replace('[::1]', '127.0.0.1')).port) || port;

  // The single owner of this process's shutdown. Guarded so a second signal —
  // or a test calling it twice — can never close the application twice.
  let closing: Promise<number> | null = null;
  const shutdown = (signal: string): Promise<number> => {
    if (closing) return closing;
    closing = (async () => {
      logger.info('shutdown requested', { signal });
      await app.close();
      await database.close();
      logger.info('shutdown complete', { signal, drained: true });
      return 0;
    })();
    return closing;
  };

  // Installed before readiness is announced: announcing first leaves a window
  // in which an orchestrator's SIGTERM finds no listener and kills the process
  // uncleanly.
  if (options.installSignalHandlers !== false) {
    const exit = options.onExit ?? ((code: number) => process.exit(code));
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.on(signal, () => {
        void shutdown(signal).then(exit);
      });
    }
  }

  logger.info('api started', {
    appEnv: config.APP_ENV,
    port: boundPort,
    providerMode: config.PROVIDER_MODE,
  });

  return { app, port: boundPort, shutdown };
}

if (require.main === module) {
  void startApi();
}

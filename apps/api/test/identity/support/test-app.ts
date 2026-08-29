import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Client } from 'pg';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { loadConfig, type ApiConfig } from '@vyra/config';
import { createDatabase, queue, runMigrations, type VyraDatabase } from '@vyra/database';
import { MOCK_PORTS, type AvatarProvider, type StorageProvider, type VoiceProvider } from '@vyra/providers';
import {
  currentTotpCode,
  encryptMfaSecret,
  generateTotpSecret,
  hashPassword,
  OWASP_MINIMUM_ARGON2_PARAMS,
} from '@vyra/security';
import { AppModule } from '../../../src/app.module';
import { ProblemDetailsFilter } from '../../../src/common/filters/problem-details.filter';
import { MockSocialOAuthTransport } from '../../../src/modules/social-connections/infrastructure/mock-oauth-transport';
import type { SocialOAuthTransport } from '../../../src/modules/social-connections/domain/ports';
import {
  startEphemeralPostgres,
  stopEphemeralPostgres,
  uniqueDatabaseName,
  type EphemeralPostgres,
} from '../../../../../packages/database/test/support/ephemeral-postgres';

const MIGRATIONS_DIR = join(__dirname, '..', '..', '..', '..', '..', 'packages', 'database', 'migrations');

/** Fixed test-only keys — never real secrets, never used outside this harness. */
const TEST_CSRF_KEY = Buffer.alloc(32, 7);
const TEST_MFA_KEY = Buffer.alloc(32, 9);
const TEST_SOCIAL_TOKEN_KEY = Buffer.alloc(32, 11);
const TEST_OAUTH_STATE_KEY = Buffer.alloc(32, 13);

export interface TestApp {
  app: INestApplication;
  server: import('http').Server;
  admin: Client;
  database: VyraDatabase;
  config: ApiConfig;
  seedPortalUser(overrides?: Partial<SeedUserOptions>): Promise<SeededUser>;
  seedInternalUser(overrides?: Partial<SeedUserOptions>): Promise<SeededUser>;
  /** P3.06 AC-5 / P5.02 — grants `userId` the distinct `identity_owner` right for `tenantId`. */
  grantIdentityOwner(tenantId: string, userId: string): Promise<void>;
  close(): Promise<void>;
}

export interface SeedUserOptions {
  email: string;
  password: string;
  tenantId: string | null;
  internalRole: string | null;
  mfaEnrolled: boolean;
  mfaSecretEncrypted: Buffer | null;
}

export interface SeededUser {
  id: string;
  email: string;
  password: string;
  tenantId: string | null;
}

export interface TestAppOptions {
  /** Override any ApiConfig field (e.g. tiny lockout/rate-limit thresholds for a fast test). */
  configOverrides?: Partial<Record<string, string>>;
  /**
   * P5 — override the mock providers `governance` is booted with (e.g. a
   * `MockVoiceProvider({ cloneState: 'pending' })` to exercise FF-12's
   * "provider has not confirmed verification" path).
   */
  avatarProvider?: AvatarProvider;
  voiceProvider?: VoiceProvider;
  /** P11.07 — override the mock storage provider (e.g. to assert a signed-URL request shape). */
  storageProvider?: StorageProvider;
  /** P13.02 — override the mock OAuth transport (e.g. to assert an authorization-url shape or a failing exchange). */
  socialOAuthTransport?: SocialOAuthTransport;
  /** P13.02 AC-4 — override the per-platform OAuth scope list (e.g. to assert it reaches the authorization URL). */
  socialOAuthScopes?: Partial<Record<'instagram' | 'facebook' | 'tiktok', string[]>>;
  /** P8.12 — override a catalog threshold (e.g. a tiny `maxScriptRevisions` to test T07's block path fast). */
  workflowCatalogOverrides?: Partial<{
    maxScriptRevisions: number;
    ingestionRetryBudget: number;
    retentionDays: number;
  }>;
  /**
   * ADR-0036 — override the SQS endpoint for `GET /studio/queues`'s
   * in-flight/DLQ-depth metrics (e.g. a real LocalStack endpoint from
   * `startEphemeralLocalstack()` for the one suite that asserts the real
   * metrics path). Defaults to a guaranteed-refused local address
   * (`127.0.0.1:1`, nothing ever listens on port 1) so every other suite's
   * boot stays fast and never attempts to reach real AWS — `resolveQueueUrl`
   * catches the immediate connection failure and reports `available: false`.
   */
  sqsEndpoint?: string;
}

let pgHarness: EphemeralPostgres | null = null;

export async function bootTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  if (!pgHarness) pgHarness = startEphemeralPostgres();
  if (!pgHarness.available) {
    throw new Error(`class 2 harness unavailable: ${pgHarness.reason}`);
  }

  const dbName = uniqueDatabaseName();
  const bootstrap = new Client({ connectionString: pgHarness.adminUrl });
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE ${dbName}`);
  await bootstrap.end();

  // NFR-12 (environmentScoped, packages/config): the identifier must name
  // "development" and no other environment. The ephemeral harness's URL
  // names neither, so a real (harmless) connection parameter carries it —
  // `application_name` is a genuine libpq option, not a magic query string.
  const dbUrl = `${pgHarness.adminUrl.replace(/\/[^/]+$/, `/${dbName}`)}?application_name=vyra-development-test`;
  const admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  await runMigrations(admin as never, MIGRATIONS_DIR);

  const config = loadConfig({
    kind: 'api',
    source: {
      APP_ENV: 'development',
      PROVIDER_MODE: 'mock',
      COMMIT_SHA: 'testsha01',
      LOG_LEVEL: 'fatal',
      DATABASE_URL: dbUrl,
      // Small, fast, deterministic thresholds unless a test overrides them.
      ARGON2_MEMORY_COST_KIB: '19456',
      ARGON2_TIME_COST: '1',
      ARGON2_PARALLELISM: '1',
      SESSION_IDLE_TIMEOUT_MINUTES: '30',
      SESSION_ABSOLUTE_TIMEOUT_MINUTES: '720',
      AUTH_LOCKOUT_MAX_ATTEMPTS: '3',
      AUTH_LOCKOUT_DURATION_MINUTES: '15',
      AUTH_RATE_LIMIT_IP_WINDOW_SECONDS: '60',
      AUTH_RATE_LIMIT_IP_MAX_ATTEMPTS: '1000',
      AUTH_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: '60',
      AUTH_RATE_LIMIT_ACCOUNT_MAX_ATTEMPTS: '1000',
      TOTP_STEP_SECONDS: '30',
      TOTP_WINDOW_STEPS: '1',
      TOTP_DIGITS: '6',
      ...options.configOverrides,
    },
  });

  const database = createDatabase({ url: dbUrl, role: 'vyra_app' });

  const app = await NestFactory.create(
    AppModule.register({
      commitSha: config.COMMIT_SHA,
      database,
      identity: {
        database,
        config,
        secrets: { csrfSigningKey: TEST_CSRF_KEY, mfaEncryptionKey: TEST_MFA_KEY },
      },
      governance: {
        database,
        avatarProvider: options.avatarProvider ?? MOCK_PORTS.avatar(),
        voiceProvider: options.voiceProvider ?? MOCK_PORTS.voice(),
      },
      content: { database, scriptWordsPerMinute: 150, maxScriptRevisions: 5 },
      calendar: { database },
      socialConnections: {
        database,
        transport: options.socialOAuthTransport ?? new MockSocialOAuthTransport(),
        config: {
          tokenEncryptionKey: TEST_SOCIAL_TOKEN_KEY,
          oauthStateSigningKey: TEST_OAUTH_STATE_KEY,
          oauthStateMaxAgeMs: 10 * 60 * 1000,
          scopesByPlatform: {
            instagram: [],
            facebook: [],
            tiktok: [],
            ...options.socialOAuthScopes,
          },
        },
      },
      performance: { database },
      notifications: { database },
      commercial: { database },
      knowledge: {
        database,
        storageProvider: options.storageProvider ?? MOCK_PORTS.storage(),
        uploadTtlSeconds: 15 * 60,
      },
      // P8.12 — small, fast, deterministic thresholds unless a test overrides them.
      workflow: {
        catalog: {
          maxScriptRevisions: 5,
          ingestionRetryBudget: 3,
          retentionDays: 90,
          ...options.workflowCatalogOverrides,
        },
        storageProvider: options.storageProvider ?? MOCK_PORTS.storage(),
        signedUrlTtlSeconds: 15 * 60,
        sqsClient: queue.createSqsClient({ endpoint: options.sqsEndpoint ?? 'http://127.0.0.1:1' }),
        videoProvider: MOCK_PORTS.video(),
      },
    }),
    { logger: false },
  );
  // A real (if minimal) logger: an unmapped exception must be visible while
  // debugging a test, even though the client only ever sees `internal_error`.
  app.useGlobalFilters(
    new ProblemDetailsFilter({
      error: (message, fields) => {
        if (process.env.VYRA_TEST_VERBOSE) console.error('[test-app]', message, fields);
      },
    }),
  );
  await app.init();
  const server = app.getHttpServer() as import('http').Server;

  async function seedUser(opts: SeedUserOptions): Promise<SeededUser> {
    const id = randomUUID();
    const passwordHash = await hashPassword(opts.password, OWASP_MINIMUM_ARGON2_PARAMS);
    await admin.query(
      `INSERT INTO "user"
         (id, email, password_hash, type, internal_role, mfa_enrolled, mfa_secret_encrypted)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        opts.email,
        passwordHash,
        opts.internalRole ? 'internal' : 'portal',
        opts.internalRole,
        opts.mfaEnrolled,
        opts.mfaSecretEncrypted,
      ],
    );
    if (opts.tenantId) {
      const tenantExists = await admin.query('SELECT 1 FROM tenant WHERE id = $1', [opts.tenantId]);
      if (tenantExists.rowCount === 0) {
        await admin.query(`INSERT INTO tenant (id, name, slug) VALUES ($1, $2, $3)`, [
          opts.tenantId,
          `Tenant ${opts.tenantId.slice(0, 8)}`,
          `tenant-${opts.tenantId.slice(0, 8)}`,
        ]);
      }
      await admin.query(
        `INSERT INTO membership (id, tenant_id, user_id, role) VALUES ($1, $2, $3, 'portal_user')`,
        [randomUUID(), opts.tenantId, id],
      );
    }
    return { id, email: opts.email, password: opts.password, tenantId: opts.tenantId };
  }

  return {
    app,
    server,
    admin,
    database,
    config,
    seedPortalUser: (overrides) =>
      seedUser({
        email: `portal-${randomUUID()}@vyra.test`,
        password: 'Correct-Horse-Battery-9!', // ff19:allow fixed test-fixture password, not a real credential
        tenantId: randomUUID(),
        internalRole: null,
        mfaEnrolled: false,
        mfaSecretEncrypted: null,
        ...overrides,
      }),
    seedInternalUser: (overrides) =>
      seedUser({
        email: `internal-${randomUUID()}@vyra.test`,
        password: 'Correct-Horse-Battery-9!', // ff19:allow fixed test-fixture password, not a real credential
        tenantId: null,
        internalRole: 'OPERATIONS_MANAGER',
        mfaEnrolled: false,
        mfaSecretEncrypted: null,
        ...overrides,
      }),
    grantIdentityOwner: async (tenantId, userId) => {
      await admin.query(
        `INSERT INTO identity_owner_grant (id, tenant_id, user_id) VALUES ($1, $2, $3)`,
        [randomUUID(), tenantId, userId],
      );
    },
    close: async () => {
      await app.close();
      await database.close();
      await admin.end();
      const cleanup = new Client({ connectionString: pgHarness!.adminUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await cleanup.end();
    },
  };
}

/** Call once, in a top-level `afterAll`, after every suite in a file has closed its own app. */
export function stopHarness(): void {
  stopEphemeralPostgres();
}

/**
 * Encrypts `secret` with the same fixed test-only MFA key the harness's
 * `IdentityModule` is booted with, so a test can seed a user as already
 * MFA-enrolled (`mfaSecretEncrypted`) and drive the challenge with
 * `currentTotpCode` without a real enrolment round trip.
 */
export function encryptTestMfaSecret(secret: string): Buffer {
  return encryptMfaSecret(secret, TEST_MFA_KEY);
}

/** A fresh base32 TOTP secret for a seeded, already-enrolled test user. */
export function newTestTotpSecret(): string {
  return generateTotpSecret();
}

/** The current TOTP code for a seeded test user's secret. */
export function currentTestTotpCode(secret: string, now?: number): string {
  return currentTotpCode(secret, undefined, now);
}

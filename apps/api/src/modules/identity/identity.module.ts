import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { ApiConfig } from '@vyra/config';
import type { VyraDatabase } from '@vyra/database';
import { FixedWindowRateLimiter } from '@vyra/security';
import { DATABASE } from '../../common/database/database.tokens';
import {
  IDENTITY_CONFIG,
  type IdentityConfig,
  type IdentitySecrets,
} from './application/identity-config';
import { IDENTITY_UNIT_OF_WORK } from './domain/ports';
import { ControlService } from './application/control.service';
import { LoginService } from './application/login.service';
import { MfaService } from './application/mfa.service';
import { SessionService } from './application/session.service';
import { AuthController } from './infrastructure/auth.controller';
import { ControlController } from './infrastructure/control.controller';
import { ControlAdminController } from './infrastructure/control-admin.controller';
import { StudioAuditController } from './infrastructure/studio-audit.controller';
import { CsrfGuard } from './infrastructure/csrf.guard';
import { SessionGuard } from './infrastructure/session.guard';
import { PgIdentityUnitOfWork } from './infrastructure/identity-unit-of-work';

export type { IdentitySecrets };

export interface IdentityModuleOptions {
  database: VyraDatabase;
  config: ApiConfig;
  secrets: IdentitySecrets;
}

function buildIdentityConfig(config: ApiConfig, secrets: IdentitySecrets): IdentityConfig {
  const minute = 60_000;
  return {
    argon2: {
      memoryCostKib: config.ARGON2_MEMORY_COST_KIB,
      timeCost: config.ARGON2_TIME_COST,
      parallelism: config.ARGON2_PARALLELISM,
    },
    passwordPolicy: {
      minLength: config.PASSWORD_MIN_LENGTH,
      maxLength: config.PASSWORD_MAX_LENGTH,
      requireSymbol: config.PASSWORD_REQUIRE_SYMBOL,
      requireMixedCase: config.PASSWORD_REQUIRE_MIXED_CASE,
      requireDigit: config.PASSWORD_REQUIRE_DIGIT,
    },
    sessionTimeouts: {
      idleTimeoutMs: config.SESSION_IDLE_TIMEOUT_MINUTES * minute,
      absoluteTimeoutMs: config.SESSION_ABSOLUTE_TIMEOUT_MINUTES * minute,
    },
    lockout: {
      maxAttempts: config.AUTH_LOCKOUT_MAX_ATTEMPTS,
      lockoutDurationMs: config.AUTH_LOCKOUT_DURATION_MINUTES * minute,
    },
    totp: {
      stepSeconds: config.TOTP_STEP_SECONDS,
      windowSteps: config.TOTP_WINDOW_STEPS,
      digits: config.TOTP_DIGITS,
    },
    csrfSecret: secrets.csrfSigningKey,
    mfaEncryptionKey: secrets.mfaEncryptionKey,
    rateLimiters: {
      perIp: new FixedWindowRateLimiter({
        windowMs: config.AUTH_RATE_LIMIT_IP_WINDOW_SECONDS * 1_000,
        maxRequests: config.AUTH_RATE_LIMIT_IP_MAX_ATTEMPTS,
      }),
      perAccount: new FixedWindowRateLimiter({
        windowMs: config.AUTH_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS * 1_000,
        maxRequests: config.AUTH_RATE_LIMIT_ACCOUNT_MAX_ATTEMPTS,
      }),
    },
  };
}

/**
 * `identity` — module 1 of `architecture.md` §4: "Users, credentials,
 * sessions, MFA." Owns login, logout, MFA enrolment/challenge, session
 * self-service and the two `control/users` administrative routes
 * (`api-contracts.md` §5) that this epic's own acceptance criteria require
 * (role change, session revocation — P3.08 AC-1, EX-P3-01).
 *
 * `SessionGuard` and `CsrfGuard` are registered as `APP_GUARD` (global,
 * ordered) rather than left to each controller's `@UseGuards`, so a future
 * controller anywhere in `apps/api` inherits the same enforcement without
 * remembering to bind it — the fail-closed default in `SessionGuard`
 * (missing `@Guard` metadata ⇒ denied) is only meaningful if it truly runs on
 * every route.
 */
@Module({})
export class IdentityModule {
  static register(options: IdentityModuleOptions): DynamicModule {
    return {
      module: IdentityModule,
      controllers: [AuthController, ControlController, ControlAdminController, StudioAuditController],
      providers: [
        { provide: DATABASE, useValue: options.database },
        { provide: IDENTITY_CONFIG, useValue: buildIdentityConfig(options.config, options.secrets) },
        { provide: IDENTITY_UNIT_OF_WORK, useClass: PgIdentityUnitOfWork },
        LoginService,
        MfaService,
        SessionService,
        ControlService,
        SessionGuard,
        CsrfGuard,
        { provide: APP_GUARD, useExisting: SessionGuard },
        { provide: APP_GUARD, useExisting: CsrfGuard },
      ],
      exports: [DATABASE],
    };
  }
}

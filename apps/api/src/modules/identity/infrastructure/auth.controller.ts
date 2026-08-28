import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  API_BASE_PATH,
  loginRequestSchema,
  mfaChallengeRequestSchema,
  mfaConfirmRequestSchema,
  sessionInfoSchema,
  type LoginResponse,
  type SessionInfo,
} from '@vyra/contracts';
import { currentCorrelationId } from '@vyra/observability';
import { authenticatedRoute, publicRoute } from '@vyra/security';
import { ContractBody } from '../../../common/pipes/contract';
import { IDENTITY_CONFIG, type IdentityConfig } from '../application/identity-config';
import { LoginService } from '../application/login.service';
import { MfaService } from '../application/mfa.service';
import { SessionService, type ResolvedSession } from '../application/session.service';
import { clearSessionCookies, readSessionCookie, setSessionCookies } from './cookies';
import { CurrentSession } from './current-session.decorator';
import { mapIdentityError } from './error-mapping';
import { Guard } from '../../../common/guards/route-guard.decorator';

/**
 * `POST /api/v1/auth/*` — login, logout, MFA enrolment and challenge, session
 * self-service (P3.02, P3.03, P3.05).
 *
 * `SessionGuard` then `CsrfGuard` are bound globally as `APP_GUARD`
 * (`identity.module.ts`), so every route in the process — not only this
 * controller's — is enforced without a per-controller `@UseGuards`. `login`
 * itself is reachable with no session by declaring `@Guard(publicRoute())`.
 */
@Controller(`${API_BASE_PATH}/auth`)
export class AuthController {
  // See SessionGuard's constructor comment: every parameter is explicitly
  // `@Inject`-ed — esbuild's `emitDecoratorMetadata` does not reliably emit
  // `design:paramtypes` for a constructor mixing decorated and undecorated
  // parameters, which crashes Nest's DI container at boot rather than
  // raising a catchable error.
  constructor(
    @Inject(LoginService) private readonly login: LoginService,
    @Inject(MfaService) private readonly mfa: MfaService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Guard(publicRoute('Login itself has no pre-existing session to authorize against.'))
  async loginHandler(
    @ContractBody(loginRequestSchema) body: { email: string; password: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    try {
      const outcome = await this.login.login({
        email: body.email,
        password: body.password,
        ip: req.ip ?? null,
        userAgent: req.headers['user-agent'] ?? null,
        correlationId: currentCorrelationId() ?? null,
      });

      setSessionCookies(
        res,
        outcome.sessionToken.raw,
        outcome.sessionToken.hash,
        this.config.csrfSecret,
        this.config.sessionTimeouts.absoluteTimeoutMs,
      );

      return { status: outcome.status };
    } catch (error) {
      mapIdentityError(error);
    }
  }

  @Post('logout')
  @HttpCode(204)
  @Guard(authenticatedRoute(undefined, { note: 'Any authenticated role may log out.' }))
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const raw = readSessionCookie(req);
    if (raw) await this.sessions.logout(raw);
    clearSessionCookies(res);
  }

  @Get('session')
  @Guard(authenticatedRoute(undefined, { note: 'Returns only the caller\'s own session.' }))
  session(@CurrentSession() resolved: ResolvedSession): SessionInfo {
    return sessionInfoSchema.parse({
      userId: resolved.user.id,
      tenantId: resolved.session.tenantId,
      email: resolved.user.email,
      role: resolved.roles[0] ?? 'portal_user',
      mfaVerified: resolved.session.mfaVerified,
      issuedAt: resolved.session.issuedAt.toISOString(),
      expiresAt: resolved.session.expiresAt.toISOString(),
    });
  }

  @Get('sessions')
  @Guard(authenticatedRoute(undefined, { note: "Lists only the caller's own sessions." }))
  async listSessions(@CurrentSession() resolved: ResolvedSession) {
    const own = await this.sessions.listOwn(resolved.user.id);
    return {
      data: own.map((s) => ({
        id: s.hash,
        issuedAt: s.issuedAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        current: s.hash === resolved.session.hash,
      })),
    };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @Guard(
    authenticatedRoute(undefined, {
      objectScope: true,
      note: 'A session belonging to someone else renders 404, never 403 (api-contracts.md §2).',
    }),
  )
  async revokeSession(@CurrentSession() resolved: ResolvedSession, @Param('id') id: string): Promise<void> {
    try {
      await this.sessions.revokeOwn(resolved.user.id, id);
    } catch (error) {
      mapIdentityError(error);
    }
  }

  @Post('mfa/enroll')
  @Guard(authenticatedRoute(undefined, { note: 'Reachable even on a session pending MFA verification.' }))
  async mfaEnroll(@CurrentSession() resolved: ResolvedSession) {
    try {
      return await this.mfa.enroll(resolved.user.id, currentCorrelationId() ?? null);
    } catch (error) {
      mapIdentityError(error);
    }
  }

  @Post('mfa/confirm')
  @HttpCode(204)
  @Guard(authenticatedRoute(undefined, { note: 'Reachable even on a session pending MFA verification.' }))
  async mfaConfirm(
    @CurrentSession() resolved: ResolvedSession,
    @ContractBody(mfaConfirmRequestSchema) body: { code: string },
  ): Promise<void> {
    try {
      await this.mfa.confirm(resolved.user.id, resolved.session.hash, body.code, currentCorrelationId() ?? null);
    } catch (error) {
      mapIdentityError(error);
    }
  }

  @Post('mfa/challenge')
  @HttpCode(204)
  @Guard(authenticatedRoute(undefined, { note: 'Reachable even on a session pending MFA verification.' }))
  async mfaChallenge(
    @CurrentSession() resolved: ResolvedSession,
    @ContractBody(mfaChallengeRequestSchema) body: { code: string },
  ): Promise<void> {
    try {
      await this.mfa.challenge(resolved.user.id, resolved.session.hash, body.code, currentCorrelationId() ?? null);
    } catch (error) {
      mapIdentityError(error);
    }
  }
}

import { Controller, HttpCode, Inject, Param, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { API_BASE_PATH } from '@vyra/contracts';
import {
  PLATFORM_TENANT_ID,
  recordWebhookEvent,
  withTenant,
  type VyraDatabase,
} from '@vyra/database';
import { publicRoute, type WebhookSignatureVerifier } from '@vyra/security';
import { AppError } from '../common/errors/app-error';
import { Guard } from '../common/guards/route-guard.decorator';
import { VYRA_DATABASE, WEBHOOK_SIGNATURE_VERIFIER } from './webhooks.tokens';

/**
 * Webhook intake (P7.06) — `api-contracts.md` §6, `provider-architecture.md`
 * §8, ADR-0031.
 *
 * `POST /webhooks/{provider}`: no session, signature-verified, responds 2xx
 * immediately, performs no business logic inline.
 *
 * **AC-5 — CSRF**: this route is exempt from CSRF protection by design, not
 * by omission. CSRF defends session/cookie-based auth from being driven by an
 * unrelated origin; this route carries no session and no cookie — the caller
 * is an external provider's server, and the signature (verified below) is the
 * entire authentication mechanism. No CSRF middleware exists anywhere in this
 * codebase yet (there is nothing to bypass); this comment is the explicit
 * record the AC requires, so that when one is added, it is added scoped to
 * exclude webhook routes deliberately rather than by accident.
 *
 * `provider-architecture.md` §8's ordered steps are honoured literally: an
 * unverified signature is REJECTED before step 2 (persist) ever runs — no
 * row is written, so there is no state effect whatsoever (AC-1, EX-P7-03).
 * P7's own scope treats every provider as requiring a signature; a provider
 * with no signature scheme at all (`provider-architecture.md` §8's
 * "unverifiable... untrusted hint" case) is provider-specific adapter work
 * for `P11`/`P13` ("Out of scope" in this story), not P7's endpoint shape.
 */

interface RequestWithRawBody extends Request {
  /** Captured by the `verify` hook on the global body parser (`main.ts`) — the exact bytes received. */
  rawBody?: Buffer;
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

@Controller(`${API_BASE_PATH}/webhooks`)
export class WebhooksController {
  constructor(
    @Inject(VYRA_DATABASE) private readonly db: VyraDatabase,
    @Inject(WEBHOOK_SIGNATURE_VERIFIER) private readonly verifier: WebhookSignatureVerifier,
  ) {}

  @Post(':provider')
  @HttpCode(200)
  @Guard(
    publicRoute(
      'No session exists — the caller is an external provider server. The ' +
        'verified signature (checked first, below) is the entire authentication ' +
        'mechanism (P7.06 AC-1, ADR-0031).',
    ),
  )
  async receive(
    @Param('provider') provider: string,
    @Req() request: RequestWithRawBody,
  ): Promise<{ status: 'accepted' }> {
    const rawBody = request.rawBody ?? Buffer.alloc(0);
    const headers: Record<string, string | undefined> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      headers[name.toLowerCase()] = firstHeaderValue(value);
    }

    // AC-1 — verification runs first, on the raw body only. Nothing below
    // this point reads a business field until it returns true.
    const verified = await this.verifier.verify({ provider, rawBody, headers });
    if (!verified) {
      throw new UnauthorizedException('webhook signature verification failed');
    }

    // AC-3 — the payload is a hint, not authority: it is stored for the
    // provider-specific handler / reconciliation loop to act on later, never
    // trusted directly here.
    const body = (request.body ?? {}) as Record<string, unknown>;
    const providerEventId =
      typeof body.event_id === 'string'
        ? body.event_id
        : typeof body.id === 'string'
          ? body.id
          : undefined;
    if (!providerEventId) {
      throw AppError.validationFailed([
        { pointer: '/event_id', reason: 'required' },
      ]);
    }

    // AC-2 — the (provider, provider_event_id) unique index is the replay
    // guard; recordWebhookEvent's ON CONFLICT DO NOTHING makes this call
    // idempotent regardless of how many times the provider redelivers.
    await withTenant(this.db, { tenantId: PLATFORM_TENANT_ID, scope: 'platform' }, (tx) =>
      recordWebhookEvent(tx, {
        provider,
        providerEventId,
        signatureVerified: true,
        payload: body,
      }),
    );

    return { status: 'accepted' };
  }
}

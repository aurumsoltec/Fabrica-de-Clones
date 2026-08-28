import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Webhook signature verification (P7.06 AC-4, GATE-HG04).
 *
 * `provider-architecture.md` §8: "Verify signature where the provider offers
 * one; reject unverified." No vendor's actual scheme is confirmed
 * (GATE-HG04 — the HeyGen webhook catalogue and signature scheme are
 * unconfirmed), so nothing here encodes a HeyGen-specific (or any other
 * vendor's) header name or byte format. This is a **port**: a generic
 * capability the intake calls through, exactly as `provider-architecture.md`
 * §1 does for every other external system.
 */

/** The port GATE-HG04 requires the intake to verify through. */
export interface WebhookSignatureVerifier {
  verify(input: WebhookVerificationInput): Promise<boolean> | boolean;
}

export interface WebhookVerificationInput {
  provider: string;
  /** The exact bytes received — signature verification must run on the raw body, never a re-serialised copy. */
  rawBody: Buffer;
  headers: Readonly<Record<string, string | undefined>>;
}

/**
 * A generic HMAC-over-raw-body verifier, configured per provider with a
 * secret and the header the signature travels in.
 *
 * This is a standard, widely-used webhook scheme shape — not a claim about
 * any particular vendor's actual format. A real adapter wires it in (or
 * supplies its own `WebhookSignatureVerifier`) once GATE-HG04 resolves;
 * nothing here is wired to a vendor name.
 */
export interface HmacProviderConfig {
  secret: string;
  /** Header the hex-encoded HMAC-SHA256 signature is expected in. */
  signatureHeader: string;
}

export class HmacWebhookVerifier implements WebhookSignatureVerifier {
  constructor(private readonly configByProvider: Readonly<Record<string, HmacProviderConfig>>) {}

  verify(input: WebhookVerificationInput): boolean {
    const config = this.configByProvider[input.provider];
    if (!config) return false;

    const provided = input.headers[config.signatureHeader.toLowerCase()];
    if (!provided) return false;

    const expected = createHmac('sha256', config.secret).update(input.rawBody).digest('hex');

    const providedBuffer = Buffer.from(provided, 'hex');
    const expectedBuffer = Buffer.from(expected, 'hex');
    if (providedBuffer.length !== expectedBuffer.length) return false;

    // Constant-time: a length- or content-dependent early exit here would
    // leak timing information an attacker could use to forge a signature
    // byte by byte.
    return timingSafeEqual(providedBuffer, expectedBuffer);
  }
}

/**
 * Deterministic mock (mirrors `packages/providers`' P4.05 pattern):
 * verification passes exactly when a caller-supplied test header carries the
 * literal string `"valid"`, so a test can express "signed" / "unsigned" /
 * "invalid" without any real cryptography. The default in development and CI
 * (`PROVIDER_MODE=mock`), and the only implementation P7 wires anywhere,
 * since no vendor scheme is confirmed.
 */
export class MockWebhookVerifier implements WebhookSignatureVerifier {
  static readonly TEST_HEADER = 'x-mock-webhook-signature';

  verify(input: WebhookVerificationInput): boolean {
    return input.headers[MockWebhookVerifier.TEST_HEADER] === 'valid';
  }
}

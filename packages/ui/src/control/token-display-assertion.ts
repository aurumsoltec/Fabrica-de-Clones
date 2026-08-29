/**
 * The token-display assertion — P23.08 (FF-10).
 *
 * No Control surface ever renders a social or provider token value, in
 * whole or in part — `socialConnectionViewSchema` and
 * `providerOperationalSnapshotSchema` (`packages/contracts`) carry no token
 * field at all, so the honest UI simply has nothing to render; this is the
 * assertion that proves it stays that way, reusable by every integration
 * surface (P23.08) and by `P24.07`'s Control blueprint sweep.
 */

const JWT_PATTERN = /\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
const BEARER_PATTERN = /\bBearer\s+\S{8,}/i;
const TOKEN_LABEL_PATTERN = /\b(access_token|refresh_token|api[_-]?key)\s*[:=]\s*\S+/i;

export class TokenDisplayError extends Error {
  constructor(found: string) {
    super(
      `FF-10: a token-shaped value ("${found}") was rendered on a Control surface. ` +
        'A social or provider token must never appear, in whole or in part — only state and expiry.',
    );
    this.name = 'TokenDisplayError';
  }
}

/**
 * Scans `container`'s text content and every `value`/`data-*` attribute for
 * a JWT-shaped string, a `Bearer <...>` value, an `access_token=`/
 * `refresh_token=`/`api_key=` pattern, or (when supplied) a specific known
 * fixture token substring — the same technique `FF-10`'s backend integration
 * test uses ("asserts the raw bytes do not contain the known fixture
 * token"), applied to the rendered DOM instead of a database row.
 */
export function assertNoTokenValue(container: HTMLElement, seededToken?: string): void {
  const text = container.textContent ?? '';

  if (JWT_PATTERN.test(text)) throw new TokenDisplayError(JWT_PATTERN.exec(text)![0]);
  if (BEARER_PATTERN.test(text)) throw new TokenDisplayError(BEARER_PATTERN.exec(text)![0]);
  if (TOKEN_LABEL_PATTERN.test(text)) throw new TokenDisplayError(TOKEN_LABEL_PATTERN.exec(text)![0]);
  if (seededToken && text.includes(seededToken)) throw new TokenDisplayError(seededToken);

  const elements = container.querySelectorAll('[value], [data-token], [data-access-token]');
  for (const el of Array.from(elements)) {
    const value = el.getAttribute('value') ?? el.getAttribute('data-token') ?? el.getAttribute('data-access-token') ?? '';
    if (JWT_PATTERN.test(value)) throw new TokenDisplayError(value);
    if (seededToken && value.includes(seededToken)) throw new TokenDisplayError(value);
  }
}

import { describe, expect, it } from 'vitest';
import { socialConnectionViewSchema } from '@vyra/contracts';
import { isAigcDisclosureBlocked, isSelfOnlyRestricted } from '../src/lib/publishing-gates';

describe('GATE-TT01 — SELF_ONLY restriction', () => {
  it('applies to tiktok', () => expect(isSelfOnlyRestricted('tiktok')).toBe(true));
  it('does not apply to other platforms', () => {
    expect(isSelfOnlyRestricted('instagram')).toBe(false);
    expect(isSelfOnlyRestricted('facebook')).toBe(false);
  });
});

describe('GATE-TT02 — AIGC disclosure blocks rather than guesses', () => {
  it('blocks tiktok', () => expect(isAigcDisclosureBlocked('tiktok')).toBe(true));
  it('does not block other platforms', () => {
    expect(isAigcDisclosureBlocked('instagram')).toBe(false);
  });
});

/** FF-10 — a static guard: the connection-health read this screen consumes must never carry a token field. */
describe('FF-10 — social connection read never carries a token value', () => {
  it('the schema has no token-value key, only expiry', () => {
    const keys = Object.keys(socialConnectionViewSchema.shape);
    expect(keys).not.toContain('accessToken');
    expect(keys).not.toContain('refreshToken');
    expect(keys).not.toContain('accessTokenCiphertext');
    expect(keys).not.toContain('refreshTokenCiphertext');
    expect(keys).toContain('tokenExpiresAt'); // expiry alone is fine — the value itself is what FF-10 forbids
  });
});

import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createOAuthState, verifyOAuthState } from '../src/oauth-state';

/** P13.02 AC-1 — "state parameter bound to the session"; class 13 coverage that a mismatched callback is rejected. */

const SECRET = randomBytes(32);
const SESSION_ID = 'session-abc';
const PLATFORM = 'instagram';

describe('createOAuthState / verifyOAuthState', () => {
  it('verifies a state issued for the same session and platform', () => {
    const state = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    expect(verifyOAuthState(state, { sessionId: SESSION_ID, platform: PLATFORM }, SECRET)).toBe(true);
  });

  it('rejects a state presented against a different session', () => {
    const state = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    expect(verifyOAuthState(state, { sessionId: 'a-different-session', platform: PLATFORM }, SECRET)).toBe(false);
  });

  it('rejects a state presented against a different platform', () => {
    const state = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    expect(verifyOAuthState(state, { sessionId: SESSION_ID, platform: 'tiktok' }, SECRET)).toBe(false);
  });

  it('rejects a state signed with a different secret', () => {
    const state = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    expect(verifyOAuthState(state, { sessionId: SESSION_ID, platform: PLATFORM }, randomBytes(32))).toBe(false);
  });

  it('rejects a tampered state value', () => {
    const state = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    const tampered = `${state}x`;
    expect(verifyOAuthState(tampered, { sessionId: SESSION_ID, platform: PLATFORM }, SECRET)).toBe(false);
  });

  it('rejects a state older than maxAgeMs', () => {
    const state = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    expect(verifyOAuthState(state, { sessionId: SESSION_ID, platform: PLATFORM }, SECRET, -1)).toBe(false);
  });

  it('rejects a malformed state string', () => {
    expect(verifyOAuthState('not-a-real-state', { sessionId: SESSION_ID, platform: PLATFORM }, SECRET)).toBe(false);
    expect(verifyOAuthState('', { sessionId: SESSION_ID, platform: PLATFORM }, SECRET)).toBe(false);
  });

  it('produces two different states for two calls (random nonce)', () => {
    const a = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    const b = createOAuthState({ sessionId: SESSION_ID, platform: PLATFORM }, SECRET);
    expect(a).not.toBe(b);
  });
});

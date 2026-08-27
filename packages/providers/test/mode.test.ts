import { describe, expect, it } from 'vitest';
import {
  PROVIDER_MODES,
  ProviderModeError,
  REQUIRED_LIVE_CREDENTIALS,
  billableVendors,
  defaultProviderMode,
  resolveProviderModes,
} from '../src/mode';
import {
  BillableProviderCallError,
  isProviderHost,
} from '../../../test/support/no-billable-provider';

/**
 * P4.06 — PROVIDER_MODE switching.
 * P4.09 — FF-08, no billable provider call in CI.
 */

describe('P4.06 AC-1 — mode is selected per provider and validated at boot', () => {
  it('declares exactly mock and live (ADR-0011)', () => {
    expect([...PROVIDER_MODES]).toEqual(['mock', 'live']);
  });

  it('applies the default to every vendor', () => {
    const resolved = resolveProviderModes({ defaultMode: 'mock' });
    expect(Object.values(resolved.byVendor).every((m) => m === 'mock')).toBe(true);
    expect(resolved.anyLive).toBe(false);
  });

  it('a per-vendor override puts only that vendor live', () => {
    const resolved = resolveProviderModes({
      defaultMode: 'mock',
      overrides: { heygen: 'live' },
      availableCredentials: new Set(['HEYGEN_API_KEY']),
    });
    expect(resolved.byVendor.heygen).toBe('live');
    expect(resolved.byVendor.elevenlabs).toBe('mock');
    expect(resolved.anyLive).toBe(true);
  });

  it('rejects a mode outside the enum at boot', () => {
    expect(() =>
      resolveProviderModes({
        defaultMode: 'sandbox' as never,
      }),
    ).toThrow();
  });
});

describe('P4.06 AC-2 — live requires credentials; absence fails boot', () => {
  it('refuses live when the credential is absent', () => {
    expect(() =>
      resolveProviderModes({
        defaultMode: 'mock',
        overrides: { heygen: 'live' },
        availableCredentials: new Set(),
      }),
    ).toThrow(ProviderModeError);
  });

  it('names the missing key and refuses to fall back silently', () => {
    try {
      resolveProviderModes({
        defaultMode: 'mock',
        overrides: { meta: 'live' },
        availableCredentials: new Set(['META_APP_SECRET']),
      });
      expect.unreachable('should have thrown');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('META_ACCESS_TOKEN');
      expect(message).toContain('Refusing to fall back to mock');
    }
  });

  it('never echoes a credential value, only its name', () => {
    const secret = ['sk', 'live', 'must', 'not', 'leak'].join('-');
    try {
      resolveProviderModes({
        defaultMode: 'mock',
        overrides: { openai: 'live' },
        availableCredentials: new Set([`OPENAI_API_KEY=${secret}`]),
      });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
      expect((error as Error).message).toContain('OPENAI_API_KEY');
    }
  });

  it('succeeds when every required credential is present', () => {
    expect(() =>
      resolveProviderModes({
        defaultMode: 'mock',
        overrides: { meta: 'live' },
        availableCredentials: new Set(['META_APP_SECRET', 'META_ACCESS_TOKEN']),
      }),
    ).not.toThrow();
  });

  it('every billable vendor declares at least one required credential', () => {
    for (const vendor of ['heygen', 'elevenlabs', 'deepseek', 'openai', 'meta', 'tiktok'] as const) {
      expect(REQUIRED_LIVE_CREDENTIALS[vendor].length).toBeGreaterThan(0);
    }
  });
});

describe('P4.06 AC-3 — mock is the default; live must be explicit', () => {
  it('the default is mock', () => {
    expect(defaultProviderMode()).toBe('mock');
  });

  it('omitting the mode never yields live', () => {
    const resolved = resolveProviderModes({ defaultMode: defaultProviderMode() });
    expect(billableVendors(resolved)).toEqual([]);
  });
});

describe('P4.09 / FF-08 — CI can never spend provider credit', () => {
  it('AC-1 — live mode is refused outright in CI', () => {
    expect(() =>
      resolveProviderModes({
        defaultMode: 'mock',
        overrides: { heygen: 'live' },
        availableCredentials: new Set(['HEYGEN_API_KEY']),
        isCi: true,
      }),
    ).toThrow(/refused for "heygen" in CI/);
  });

  it('AC-1 — even with every credential present, CI stays mock', () => {
    expect(() =>
      resolveProviderModes({
        defaultMode: 'live',
        availableCredentials: new Set(Object.values(REQUIRED_LIVE_CREDENTIALS).flat()),
        isCi: true,
      }),
    ).toThrow(/FF-08/);
  });

  it('AC-2 — the suite runs with PROVIDER_MODE forced to mock', () => {
    expect(process.env.PROVIDER_MODE).toBe('mock');
  });

  it.each([
    'api.heygen.com',
    'api.elevenlabs.io',
    'api.openai.com',
    'api.deepseek.com',
    'graph.facebook.com',
    'open.tiktokapis.com',
    's3.eu-west-1.amazonaws.com',
  ])('AC-2 — %s is recognised as a billable provider host', (host) => {
    expect(isProviderHost(host)).toBe(true);
  });

  it('does not police unrelated hosts', () => {
    expect(isProviderHost('127.0.0.1')).toBe(false);
    expect(isProviderHost('storage.mock.invalid')).toBe(false);
  });

  it('AC-2 — an outbound call to a provider host fails the run', async () => {
    await expect(fetch('https://api.openai.com/v1/chat/completions')).rejects.toBeInstanceOf(
      BillableProviderCallError,
    );
  });

  it('AC-2 — the failure names the URL so the offending call is findable', async () => {
    await expect(fetch('https://api.heygen.com/v2/video')).rejects.toThrow(/api\.heygen\.com/);
  });

  it('AC-3 — the guard is a suite-wide setup file, not a per-test opt-in', () => {
    // Proof: this test never installed anything, yet the guard is active.
    expect(globalThis.fetch.name).not.toBe('fetch');
  });
});

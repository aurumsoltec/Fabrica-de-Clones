import { describe, it, expect } from 'vitest';
import {
  buildEgressGuardConfig,
  EgressDeniedError,
  guardedFetch,
  resolveForEgress,
  type DnsLookupFn,
  type EgressTransport,
} from './egress-guard';

/**
 * P9.06 verification gate — class 13 SSRF denial tests. FF-25's own list:
 * "security tests attempting fetches to 127.0.0.1, 10.0.0.1,
 *  169.254.169.254, file://, and an allowed host that redirects to a denied
 *  one; all must be refused."
 */

const CONFIG = buildEgressGuardConfig({
  allowedSchemes: 'https,http',
  allowedPorts: '443,80',
  maxRedirects: 3,
  fetchTimeoutMs: 5_000,
  maxResponseBytes: 1_000_000,
});

const lookupTo = (map: Record<string, Array<{ address: string; family: 4 | 6 }>>): DnsLookupFn =>
  async (hostname) => {
    const result = map[hostname];
    if (!result) throw new Error(`ENOTFOUND ${hostname}`);
    return result;
  };

describe('resolveForEgress — AC-1, AC-3 (FF-25 required denials)', () => {
  it('refuses a literal loopback address (127.0.0.1)', async () => {
    await expect(resolveForEgress('http://127.0.0.1/', CONFIG)).rejects.toMatchObject({
      reason: 'egress_denied_network',
    });
  });

  it('refuses a literal RFC1918 address (10.0.0.1)', async () => {
    await expect(resolveForEgress('http://10.0.0.1/', CONFIG)).rejects.toMatchObject({
      reason: 'egress_denied_network',
    });
  });

  it('refuses the cloud metadata endpoint (169.254.169.254)', async () => {
    await expect(resolveForEgress('http://169.254.169.254/latest/meta-data/', CONFIG)).rejects.toMatchObject({
      reason: 'egress_denied_network',
    });
  });

  it('refuses a non-http(s) scheme (file://)', async () => {
    await expect(resolveForEgress('file:///etc/passwd', CONFIG)).rejects.toMatchObject({
      reason: 'egress_denied_scheme',
    });
  });

  it('refuses a port outside the allowlist', async () => {
    await expect(resolveForEgress('http://example.com:8080/', CONFIG)).rejects.toMatchObject({
      reason: 'egress_denied_scheme',
    });
  });

  it('refuses when a hostname resolves to a private address', async () => {
    const lookup = lookupTo({ 'internal.example.test': [{ address: '10.1.2.3', family: 4 }] });
    await expect(resolveForEgress('https://internal.example.test/', CONFIG, lookup)).rejects.toThrow(
      EgressDeniedError,
    );
  });

  it('refuses when ANY of several resolved addresses is denied, even if listed last', async () => {
    const lookup = lookupTo({
      'multi.example.test': [
        { address: '93.184.216.34', family: 4 },
        { address: '169.254.169.254', family: 4 },
      ],
    });
    await expect(resolveForEgress('https://multi.example.test/', CONFIG, lookup)).rejects.toMatchObject({
      reason: 'egress_denied_network',
    });
  });

  it('allows a hostname that resolves only to public addresses', async () => {
    const lookup = lookupTo({ 'public.example.test': [{ address: '93.184.216.34', family: 4 }] });
    const target = await resolveForEgress('https://public.example.test/path', CONFIG, lookup);
    expect(target.pinnedAddress).toBe('93.184.216.34');
    expect(target.port).toBe(443);
  });

  it('a failed DNS resolution is refused, not silently retried against a default', async () => {
    const lookup: DnsLookupFn = async () => {
      throw new Error('ENOTFOUND');
    };
    await expect(resolveForEgress('https://gone.example.test/', CONFIG, lookup)).rejects.toMatchObject({
      reason: 'egress_denied_network',
    });
  });
});

describe('guardedFetch — AC-2 redirects are re-validated at every hop', () => {
  it('EX-P9-02: refuses when an allowed host redirects to a denied network', async () => {
    const lookup = lookupTo({
      'allowed.example.test': [{ address: '93.184.216.34', family: 4 }],
    });
    const transport: EgressTransport = async (target) => {
      if (target.url.hostname === 'allowed.example.test') {
        return {
          statusCode: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
          location: 'http://169.254.169.254/latest/meta-data/',
          body: Buffer.alloc(0),
        };
      }
      throw new Error('should never reach the redirect target');
    };

    await expect(
      guardedFetch('https://allowed.example.test/start', { config: CONFIG, lookup, transport }),
    ).rejects.toMatchObject({ reason: 'egress_denied_network' });
  });

  it('follows a redirect chain that stays inside the allowlist', async () => {
    const lookup = lookupTo({
      'hop1.example.test': [{ address: '93.184.216.1', family: 4 }],
      'hop2.example.test': [{ address: '93.184.216.2', family: 4 }],
    });
    const transport: EgressTransport = async (target) => {
      if (target.url.hostname === 'hop1.example.test') {
        return {
          statusCode: 301,
          headers: {},
          location: 'https://hop2.example.test/final',
          body: Buffer.alloc(0),
        };
      }
      return { statusCode: 200, headers: {}, body: Buffer.from('ok') };
    };

    const result = await guardedFetch('https://hop1.example.test/start', { config: CONFIG, lookup, transport });
    expect(result.statusCode).toBe(200);
    expect(result.body.toString()).toBe('ok');
    expect(result.finalUrl).toContain('hop2.example.test');
  });

  it('refuses a redirect chain longer than the configured hop budget', async () => {
    const shortConfig = { ...CONFIG, maxRedirects: 1 };
    const lookup: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
    const transport: EgressTransport = async () => ({
      statusCode: 302,
      headers: {},
      location: 'https://loops-forever.example.test/next',
      body: Buffer.alloc(0),
    });

    await expect(
      guardedFetch('https://loops-forever.example.test/start', { config: shortConfig, lookup, transport }),
    ).rejects.toMatchObject({ reason: 'egress_denied_redirect' });
  });

  it('AC-4 — a refusal never leaks the internal response to the caller', async () => {
    const lookup = lookupTo({ 'allowed.example.test': [{ address: '93.184.216.34', family: 4 }] });
    const transport: EgressTransport = async () => ({
      statusCode: 302,
      headers: { location: 'http://127.0.0.1/admin' },
      location: 'http://127.0.0.1/admin',
      body: Buffer.from('internal admin secrets'),
    });

    try {
      await guardedFetch('https://allowed.example.test/', { config: CONFIG, lookup, transport });
      expect.unreachable('expected guardedFetch to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(EgressDeniedError);
      expect(String((error as Error).message)).not.toContain('internal admin secrets');
    }
  });
});

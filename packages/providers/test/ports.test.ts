import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  AvatarProvider,
  EmailProvider,
  IntelligenceProvider,
  NotificationProvider,
  PaymentProvider,
  ProviderCapabilityRegistry,
  PublishingProvider,
  StorageProvider,
  VideoProvider,
  VoiceProvider,
} from '../src/index';

/**
 * P4.01 verification gate — "Typecheck plus class 4 harness compile green."
 *
 * The ports are interfaces, so the strongest assertions are structural: that
 * every port in `provider-architecture.md` §1 exists with the operations the
 * document names, and that no vendor shape reaches a signature.
 */

const PORTS_SRC = readFileSync(join(__dirname, '..', 'src', 'ports', 'index.ts'), 'utf8');

/**
 * Signatures only. AC-2 forbids a vendor *shape* in a signature; prose that
 * says which epic implements a vendor is documentation, not a type.
 */
const PORTS_CODE = PORTS_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const ARCH = readFileSync(
  join(process.cwd(), 'docs', 'architecture', 'provider-architecture.md'),
  'utf8',
);

describe('AC-1 — every port of provider-architecture.md §1 is declared', () => {
  const REQUIRED = [
    'VideoProvider',
    'AvatarProvider',
    'VoiceProvider',
    'IntelligenceProvider',
    'PublishingProvider',
    'ProviderCapabilityRegistry',
    'NotificationProvider',
    'PaymentProvider',
    // AC-1 names storage explicitly; architecture.md §3 requires every external
    // system to be reached only through packages/providers.
    'StorageProvider',
    // ADR-0027 extension point (AC-3).
    'EmailProvider',
  ];

  it.each(REQUIRED)('%s is exported', (name) => {
    expect(PORTS_SRC).toMatch(new RegExp(`export interface ${name}\\b`));
  });

  it('every port named in §1 appears in the implementation', () => {
    const section = ARCH.slice(ARCH.indexOf('## 1. Ports'), ARCH.indexOf('## 2.'));
    for (const name of [
      'VideoProvider', 'AvatarProvider', 'VoiceProvider', 'IntelligenceProvider',
      'PublishingProvider', 'ProviderCapabilityRegistry', 'NotificationProvider', 'PaymentProvider',
    ]) {
      expect(section, `${name} should be named in §1`).toContain(name);
      expect(PORTS_SRC).toContain(name);
    }
  });

  it.each([
    ['VideoProvider', ['submit', 'poll', 'fetchAsset']],
    ['AvatarProvider', ['provision', 'getCapabilities', 'revoke']],
    ['VoiceProvider', ['createClone', 'getCloneState', 'synthesize', 'revoke']],
    ['IntelligenceProvider', ['complete', 'embed']],
    ['PublishingProvider', ['publish', 'fetchMetrics', 'refreshToken']],
    ['ProviderCapabilityRegistry', ['resolve', 'assertSupports']],
    ['NotificationProvider', ['send']],
  ])('%s declares the operations §1 names', (name, operations) => {
    const start = PORTS_CODE.indexOf(`export interface ${name}`);
    const body = PORTS_CODE.slice(start, PORTS_CODE.indexOf('}', start));
    for (const op of operations) expect(body).toContain(`${op}(`);
  });
});

describe('AC-2 / AC-4 — no vendor shape in a signature', () => {
  it('names no vendor SDK or vendor-specific type', () => {
    for (const vendor of [
      'HeyGen', 'heygen', 'ElevenLabs', 'elevenlabs', 'DeepSeek',
      'OpenAI', 'openai', 'TikTok', 'aws-sdk', '@aws-sdk', 'S3Client',
    ]) {
      expect(PORTS_CODE, `a signature must not name ${vendor}`).not.toContain(vendor);
    }
  });

  it('imports its types only from @vyra/contracts', () => {
    const imports = [...PORTS_CODE.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    expect(imports).toEqual(['@vyra/contracts']);
  });

  it('a second vendor can satisfy the same interface', () => {
    // Structural typing: two unrelated implementations both satisfy VideoProvider.
    const a: VideoProvider = {
      submit: async () => ({ vendor: 'mock', externalId: 'a' }),
      poll: async () => ({ ref: { vendor: 'mock', externalId: 'a' }, status: 'queued' }),
      fetchAsset: async () => ({ contentType: 'video/mp4', body: (async function* () {})() }),
    };
    const b: VideoProvider = {
      submit: async () => ({ vendor: 'heygen', externalId: 'b' }),
      poll: async () => ({ ref: { vendor: 'heygen', externalId: 'b' }, status: 'succeeded' }),
      fetchAsset: async () => ({ contentType: 'video/mp4', body: (async function* () {})() }),
    };
    expect(a).not.toBe(b);
  });
});

describe('AC-3 — PaymentProvider and EmailProvider are declared, not implemented', () => {
  it('PaymentProvider is an extension point with no operations (ADR-0029, NG2)', () => {
    const payment: PaymentProvider = { __extensionPoint: 'payment' };
    expect(payment.__extensionPoint).toBe('payment');
    const start = PORTS_CODE.indexOf('export interface PaymentProvider');
    const body = PORTS_CODE.slice(start, PORTS_CODE.indexOf('}', start));
    expect(body).not.toMatch(/\w+\s*\(/);
  });

  it('EmailProvider is an extension point with no operations (ADR-0027, NG3)', () => {
    const email: EmailProvider = { __extensionPoint: 'email' };
    expect(email.__extensionPoint).toBe('email');
  });

  it('no adapter implementation ships in P4.01 (NG1)', () => {
    expect(PORTS_CODE).not.toMatch(/class\s+\w*Provider/);
  });
});

describe('AC-5 — the package depends only on packages/contracts', () => {
  it('declares exactly that workspace edge', () => {
    const pkg = JSON.parse(
      readFileSync(join(__dirname, '..', 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string>; vyra: { allowedDependencies: string[] } };
    const edges = Object.keys(pkg.dependencies).filter((d) => d.startsWith('@vyra/'));
    expect(edges).toEqual(['@vyra/contracts']);
    expect(pkg.vyra.allowedDependencies).toEqual(['@vyra/contracts']);
  });
});

describe('the port set is usable', () => {
  it('all ten port types are referenceable', () => {
    const names: string[] = [];
    const check = (
      _a?: AvatarProvider, _b?: IntelligenceProvider, _c?: NotificationProvider,
      _d?: ProviderCapabilityRegistry, _e?: PublishingProvider, _f?: StorageProvider,
      _g?: VoiceProvider,
    ) => names.push('ok');
    check();
    expect(names).toEqual(['ok']);
  });
});

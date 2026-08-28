import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SECRET_TTL_MS,
  SecretResolutionError,
  SecretResolver,
  SecretValue,
  mockSecretValue,
  type SecretsBackend,
} from '../src/secrets';

/**
 * P4.11 — runtime credential resolver and FF-14.
 */

const backendReturning = (value: string): SecretsBackend => ({ get: async () => value });

describe('AC-1 — one resolver is the only runtime-credential path', () => {
  it('resolves a fake, non-secret fixture in mock mode', async () => {
    const resolver = new SecretResolver({ environment: 'development', mode: 'mock' });
    const secret = await resolver.resolve('heygen/api-key');
    expect(secret.reveal()).toContain('not-a-real-secret');
  });

  it('the mock fixture cannot be mistaken for a real credential by shape', () => {
    const value = mockSecretValue('/vyra/development/heygen/api-key');
    // No vendor prefix, no plausible entropy, and it says what it is.
    expect(value).toContain('not-a-real-secret');
    expect(value).not.toMatch(/^sk-/);
    expect(value).not.toMatch(/^AKIA/);
    expect(value).not.toMatch(/[A-Za-z0-9]{32,}/);
  });

  it('requires a backend in live mode rather than silently mocking', () => {
    expect(() => new SecretResolver({ environment: 'production', mode: 'live' })).toThrow(
      /requires a backend/,
    );
  });

  it('reads nothing from process.env — the backend is injected', () => {
    const source = readFileSync(
      join(__dirname, '..', 'src', 'secrets.ts'),
      'utf8',
    ) as string;
    expect(source).not.toContain('process.env');
  });
});

describe('AC-3 — the value is redaction-safe by type', () => {
  const secret = new SecretValue('heygen/api-key', 'super-secret-value');

  it('template interpolation redacts', () => {
    expect(`${secret}`).toBe('[redacted secret: heygen/api-key]');
  });

  it('JSON.stringify redacts', () => {
    expect(JSON.stringify({ secret })).not.toContain('super-secret-value');
    expect(JSON.stringify({ secret })).toContain('[redacted');
  });

  it('node inspect (console.log) redacts', () => {
    const inspected = (secret as unknown as Record<symbol, () => string>)[
      Symbol.for('nodejs.util.inspect.custom')
    ]!();
    expect(inspected).not.toContain('super-secret-value');
  });

  it('reveal() is the only way out, and is greppable', () => {
    expect(secret.reveal()).toBe('super-secret-value');
  });

  it('the raw value is a private field, not an enumerable property', () => {
    expect(Object.keys(secret)).not.toContain('value');
    expect(Object.values(secret)).not.toContain('super-secret-value');
  });

  it('never writes to disk (NFR-11)', () => {
    const source = readFileSync(
      join(__dirname, '..', 'src', 'secrets.ts'),
      'utf8',
    ) as string;
    expect(source).not.toMatch(/writeFile|createWriteStream|appendFile/);
  });
});

describe('AC-4 — secret paths are environment-scoped by construction', () => {
  it('composes the path from the environment', () => {
    const dev = new SecretResolver({ environment: 'development', mode: 'mock' });
    const prod = new SecretResolver({ environment: 'production', mode: 'mock' });
    expect(dev.pathFor('heygen/api-key')).toBe('/vyra/development/heygen/api-key');
    expect(prod.pathFor('heygen/api-key')).toBe('/vyra/production/heygen/api-key');
  });

  it('a caller cannot reach another environment — it never writes the prefix', () => {
    const dev = new SecretResolver({ environment: 'development', mode: 'mock' });
    // Traversal and absolute paths are refused outright.
    expect(() => dev.pathFor('../production/heygen/api-key')).toThrow();
    expect(() => dev.pathFor('/vyra/production/x')).toThrow();
  });

  it('rejects a name that is not a plain identifier path', () => {
    const dev = new SecretResolver({ environment: 'development', mode: 'mock' });
    for (const bad of ['', ' ', 'a b', 'a;b', '$(whoami)']) {
      expect(() => dev.pathFor(bad), bad).toThrow();
    }
  });
});

describe('AC-5 — rotation is non-disruptive; failure does not fall back', () => {
  it('caches within the TTL', async () => {
    const get = vi.fn(async () => 'v1');
    const resolver = new SecretResolver({
      environment: 'production', mode: 'live', backend: { get }, ttlMs: 1000, now: () => 0,
    });
    await resolver.resolve('heygen/api-key');
    await resolver.resolve('heygen/api-key');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('picks up a rotated version after the TTL, with no restart', async () => {
    let version = 'v1';
    let now = 0;
    const resolver = new SecretResolver({
      environment: 'production', mode: 'live',
      backend: { get: async () => version }, ttlMs: 1000, now: () => now,
    });

    expect((await resolver.resolve('k')).reveal()).toBe('v1');
    version = 'v2';
    expect((await resolver.resolve('k')).reveal(), 'still cached').toBe('v1');

    now = 1001;
    expect((await resolver.resolve('k')).reveal(), 'rotation picked up').toBe('v2');
  });

  it('a resolution failure throws provider_unavailable, never a stale value', async () => {
    let fail = false;
    let now = 0;
    const resolver = new SecretResolver({
      environment: 'production', mode: 'live',
      backend: {
        get: async () => {
          if (fail) throw new Error('secrets manager unreachable');
          return 'v1';
        },
      },
      ttlMs: 1000, now: () => now,
    });

    await resolver.resolve('k');
    fail = true;
    now = 1001;

    const error = await resolver.resolve('k').catch((e) => e);
    expect(error).toBeInstanceOf(SecretResolutionError);
    expect((error as SecretResolutionError).providerErrorClass).toBe('provider_unavailable');
  });

  it('the failure names the path but never the value', async () => {
    const resolver = new SecretResolver({
      environment: 'production', mode: 'live',
      backend: { get: async () => { throw new Error('boom'); } },
    });
    const error = (await resolver
      .resolve('heygen/api-key')
      .then(() => null)
      .catch((e: unknown) => e as Error))!;
    expect(error.message).toContain('/vyra/production/heygen/api-key');
    expect(error.message).not.toContain('boom');
  });

  it('invalidation forces a re-resolution', async () => {
    const get = vi.fn(async () => 'v1');
    const resolver = new SecretResolver({
      environment: 'production', mode: 'live', backend: { get },
    });
    await resolver.resolve('k');
    resolver.invalidate('k');
    await resolver.resolve('k');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('has a bounded default TTL', () => {
    expect(DEFAULT_SECRET_TTL_MS).toBeGreaterThan(0);
    expect(DEFAULT_SECRET_TTL_MS).toBeLessThanOrEqual(15 * 60_000);
  });

  it('observability exposes paths, never values', async () => {
    const resolver = new SecretResolver({
      environment: 'staging', mode: 'live', backend: backendReturning('v'),
    });
    await resolver.resolve('k');
    expect(resolver.cachedPaths()).toEqual(['/vyra/staging/k']);
    expect(JSON.stringify(resolver.cachedPaths())).not.toContain('"v"');
  });
});

describe('AC-6 — no test, fixture or CI job holds a live credential', () => {
  it('the CI workflow references no provider credential', () => {
    const workflow = readFileSync(
      join(process.cwd(), '.github/workflows/ci.yml'),
      'utf8',
    ) as string;
    for (const key of [
      'HEYGEN_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY',
      'DEEPSEEK_API_KEY', 'META_APP_SECRET', 'TIKTOK_CLIENT_SECRET',
    ]) {
      expect(workflow, `CI must not reference ${key}`).not.toContain(key);
    }
  });

  it('GITHUB_TOKEN remains the only secrets.* reference', () => {
    const workflow = readFileSync(
      join(process.cwd(), '.github/workflows/ci.yml'),
      'utf8',
    ) as string;
    const referenced = [...workflow.matchAll(/\$\{\{\s*secrets\.([A-Za-z0-9_]+)\s*\}\}/g)].map(
      (m) => m[1],
    );
    expect([...new Set(referenced)]).toEqual(['GITHUB_TOKEN']);
  });
});

describe('AC-2 — FF-14 is an ESLint rule that fires on a seeded violation', () => {
  it('the rule is declared with the credential-shaped key patterns', () => {
    const config = readFileSync(
      join(process.cwd(), 'eslint.boundaries.mjs'),
      'utf8',
    ) as string;
    expect(config).toContain('FF-14');
    for (const suffix of ['_API_KEY', '_SECRET', '_TOKEN', '_PRIVATE_KEY']) {
      expect(config).toContain(suffix);
    }
  });

  it('the resolver module is the only exception', () => {
    const config = readFileSync(
      join(process.cwd(), 'eslint.boundaries.mjs'),
      'utf8',
    ) as string;
    expect(config).toContain("ignores: ['packages/config/src/secrets.ts']");
  });

  it(
    'the real repository has no credential-shaped env read outside the resolver',
    () => {
      const result = spawnSync(
        join(process.cwd(), 'node_modules', '.bin', 'eslint'),
        ['apps', 'packages', '--format', 'json'],
        { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
      );
      const reports = JSON.parse(result.stdout || '[]') as Array<{
        filePath: string;
        messages: Array<{ message: string }>;
      }>;
      const ff14 = reports.flatMap((r) =>
        r.messages.filter((m) => m.message.includes('FF-14')).map((m) => `${r.filePath}: ${m.message}`),
      );
      expect(ff14, ff14.join('\n')).toEqual([]);
    },
    // A real ESLint spawn over the whole repo; the default 5s vitest timeout
    // was already marginal and P15's ~50 added apps/web files pushed it from
    // "occasionally slow" to "flaky under full-suite parallel load" (passes
    // reliably standalone at ~4.5s). Widening the budget, not the check.
    20_000,
  );
});

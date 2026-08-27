import type { AppEnvironment } from './environment';

/**
 * The single runtime-credential code path (P4.11, ADR-0022).
 *
 * AC-1: this module is the **only** code permitted to read a runtime
 * credential. FF-14 makes that enforceable — a read of a credential-shaped
 * environment key anywhere else is a lint error.
 *
 * Nothing here reaches AWS directly. The Secrets Manager client is injected, so
 * `packages/config` keeps its §2.2 dependency set and no test can accidentally
 * construct a live client.
 */

/**
 * A resolved secret.
 *
 * The value is deliberately **not** a plain string (AC-3). `toString`,
 * `toJSON` and the Node inspect hook all return a redaction marker, so a secret
 * cannot reach a log through template interpolation, `JSON.stringify`, or
 * `console.log` — the three ways FF-20 is normally bypassed by accident.
 * Reading the real value requires calling `.reveal()`, which is greppable.
 */
export class SecretValue {
  readonly #value: string;
  readonly name: string;

  constructor(name: string, value: string) {
    this.name = name;
    this.#value = value;
  }

  /** Explicit, greppable access. Everything else redacts. */
  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return `[redacted secret: ${this.name}]`;
  }

  toJSON(): string {
    return `[redacted secret: ${this.name}]`;
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `[redacted secret: ${this.name}]`;
  }
}

/** Injected transport. Implemented against AWS Secrets Manager in P17. */
export interface SecretsBackend {
  /** Fetch the current value at `path`. Throws when absent or unreachable. */
  get(path: string): Promise<string>;
}

export class SecretResolutionError extends Error {
  /** Maps to `provider_unavailable` for the caller (AC-5). */
  readonly providerErrorClass = 'provider_unavailable' as const;

  constructor(path: string, cause?: unknown) {
    // The path, never the value.
    super(`Could not resolve secret at "${path}".`);
    this.name = 'SecretResolutionError';
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * Fake values used in `PROVIDER_MODE=mock` (AC-1).
 *
 * Deliberately shaped so nothing could mistake one for a real credential: no
 * vendor prefix, no plausible entropy, and the word `not-a-real-secret` in the
 * value itself. FF-19 also cannot flag them, which is the point — a mock
 * fixture that looks like a credential defeats the secret scanner.
 */
export const mockSecretValue = (path: string): string =>
  `mock-not-a-real-secret::${path.replace(/[^a-z0-9/-]/gi, '')}`;

export interface SecretResolverOptions {
  environment: AppEnvironment;
  mode: 'mock' | 'live';
  /** Required in live mode. */
  backend?: SecretsBackend;
  /** Cache lifetime. Bounded so rotation is picked up (AC-5). */
  ttlMs?: number;
  /** Injected in tests. */
  now?: () => number;
}

interface CacheEntry {
  value: SecretValue;
  storedAt: number;
}

export const DEFAULT_SECRET_TTL_MS = 5 * 60_000;

export class SecretResolver {
  readonly #cache = new Map<string, CacheEntry>();
  readonly #now: () => number;
  readonly #ttlMs: number;

  constructor(private readonly options: SecretResolverOptions) {
    this.#now = options.now ?? Date.now;
    this.#ttlMs = options.ttlMs ?? DEFAULT_SECRET_TTL_MS;
    if (options.mode === 'live' && !options.backend) {
      throw new Error('SecretResolver requires a backend in live mode.');
    }
  }

  /**
   * AC-4 — the path is composed from the environment, so a cross-environment
   * credential is inexpressible rather than merely discouraged (NFR-12).
   *
   * A caller supplies only the logical name; it cannot reach another
   * environment's namespace because it never writes the prefix.
   */
  pathFor(name: string): string {
    if (!/^[a-z0-9][a-z0-9/_-]*$/i.test(name)) {
      throw new Error(`invalid secret name "${name}"`);
    }
    if (name.includes('..')) throw new Error(`invalid secret name "${name}"`);
    return `/vyra/${this.options.environment}/${name}`;
  }

  /** Resolve a secret, from cache when fresh. */
  async resolve(name: string): Promise<SecretValue> {
    const path = this.pathFor(name);
    const cached = this.#cache.get(path);

    // AC-5 — a bounded TTL is what makes rotation non-disruptive: the next
    // resolution after expiry picks up the new version with no restart.
    if (cached && this.#now() - cached.storedAt < this.#ttlMs) return cached.value;

    let raw: string;
    if (this.options.mode === 'mock') {
      raw = mockSecretValue(path);
    } else {
      try {
        raw = await this.options.backend!.get(path);
      } catch (error) {
        // AC-5 — fail the call rather than falling back to a stale value or to
        // the environment. A stale credential fails confusingly later; an
        // environment fallback silently defeats ADR-0022.
        throw new SecretResolutionError(path, error);
      }
    }

    const value = new SecretValue(name, raw);
    this.#cache.set(path, { value, storedAt: this.#now() });
    return value;
  }

  /** Drop a cached secret, e.g. after an authentication failure. */
  invalidate(name: string): void {
    this.#cache.delete(this.pathFor(name));
  }

  invalidateAll(): void {
    this.#cache.clear();
  }

  /** Observability only; never exposes a value. */
  cachedPaths(): string[] {
    return [...this.#cache.keys()];
  }
}

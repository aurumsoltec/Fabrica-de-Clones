import type { CapabilitySet, ProviderRef } from '@vyra/contracts';
import { ProviderError } from './errors';

/**
 * Capability registry — `provider-architecture.md` §2 (P4.04).
 *
 * "Avatar V is never assumed. Before T10 the engine calls
 *  `assertSupports(providerRef, { engine: 'avatar-v' })`. The registry reads a
 *  stored `ProviderCapabilitySnapshot`, refreshed on provisioning and on a TTL."
 *
 * ASM-HG01: capability is per provider *entity*, not per vendor — a look that
 * supports one engine says nothing about another look.
 */

/** Resolves a capability set from the provider. Supplied by the adapter. */
export type CapabilityResolver = (ref: ProviderRef) => Promise<CapabilitySet>;

export interface CapabilityRegistryOptions {
  resolver: CapabilityResolver;
  /** Snapshot lifetime. From configuration, never a literal (FF-13). */
  ttlMs: number;
  now?: () => number;
}

interface CacheEntry {
  set: CapabilitySet;
  storedAt: number;
}

/** Cache key: capabilities are per entity, so the key includes the entity id. */
const keyOf = (ref: ProviderRef) => `${ref.vendor}:${ref.externalId}`;

export class InMemoryCapabilityRegistry {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly now: () => number;

  constructor(private readonly options: CapabilityRegistryOptions) {
    this.now = options.now ?? Date.now;
  }

  /** AC-1 — queried and cached per provider entity, never assumed globally. */
  async resolve(ref: ProviderRef): Promise<CapabilitySet> {
    const key = keyOf(ref);
    const cached = this.cache.get(key);

    if (cached && this.now() - cached.storedAt < this.options.ttlMs) return cached.set;

    const set = await this.options.resolver(ref);
    this.cache.set(key, { set, storedAt: this.now() });
    return set;
  }

  /**
   * AC-2 — refuse an unsupported requirement *before* submission.
   *
   * An absent capability is refused exactly like an unsupported one: §2 says
   * "If the capability is absent or unknown, the item goes to BLOCKED with
   * reason_code = capability_unsupported. It never silently downgrades the
   * engine."
   */
  async assertSupports(ref: ProviderRef, requirement: string): Promise<void> {
    const set = await this.resolve(ref);
    const capability = set.capabilities.find((c) => c.name === requirement);

    if (!capability || !capability.supported) {
      throw new ProviderError(ref.vendor, {
        class: 'rejected',
        message: `The provider entity does not support "${requirement}".`,
        // Refused before submission, so nothing was produced.
        producedNoGeneration: true,
      });
    }
  }

  /** AC-3 — invalidation is explicit; a capability can change provider-side. */
  async invalidate(ref: ProviderRef): Promise<void> {
    this.cache.delete(keyOf(ref));
  }

  /** Drop every cached snapshot. Used on a provider-wide capability change. */
  async invalidateAll(): Promise<void> {
    this.cache.clear();
  }

  /** Observability: how many entity snapshots are cached. */
  size(): number {
    return this.cache.size;
  }
}

/**
 * The stable reason code §2 requires when a capability is missing.
 *
 * Exported so the T10 guard (P8) uses this constant rather than re-spelling the
 * string, keeping the registry the single source (AC-4).
 */
export const CAPABILITY_UNSUPPORTED_REASON = 'capability_unsupported';

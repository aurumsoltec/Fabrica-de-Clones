import { z } from 'zod';
import { PROVIDER_VENDORS, type ProviderVendor } from '@vyra/contracts';

/**
 * `PROVIDER_MODE` switching (P4.06).
 *
 * `architecture.md` §8 and ADR-0011: mode is per environment, `mock` everywhere
 * except production, and CI runs `mock` only (FF-08, `cicd.md` §2).
 *
 * AC-1 additionally requires the mode to be selectable **per provider**, so a
 * single vendor can be exercised live in a manually dispatched workflow without
 * putting every other vendor live at the same time.
 */

export const PROVIDER_MODES = ['mock', 'live'] as const;
export type ProviderMode = (typeof PROVIDER_MODES)[number];
export const providerModeSchema = z.enum(PROVIDER_MODES);

/** Credential-shaped keys each vendor needs before it may run live. */
export const REQUIRED_LIVE_CREDENTIALS: Readonly<Record<ProviderVendor, readonly string[]>> =
  Object.freeze({
    heygen: ['HEYGEN_API_KEY'],
    elevenlabs: ['ELEVENLABS_API_KEY'],
    deepseek: ['DEEPSEEK_API_KEY'],
    openai: ['OPENAI_API_KEY'],
    meta: ['META_APP_SECRET', 'META_ACCESS_TOKEN'],
    tiktok: ['TIKTOK_CLIENT_SECRET'],
    s3: [],
    mock: [],
  });

export class ProviderModeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderModeError';
  }
}

export interface ResolveModeOptions {
  /** Global default, from `packages/config`'s `PROVIDER_MODE`. */
  defaultMode: ProviderMode;
  /** Per-vendor overrides, e.g. `{ heygen: 'live' }`. */
  overrides?: Partial<Record<ProviderVendor, ProviderMode>>;
  /**
   * Which credential names are actually present.
   *
   * Names only — never values. This module decides *whether* a credential
   * exists; only the P4.11 resolver may read one, which is what FF-14 enforces.
   */
  availableCredentials?: ReadonlySet<string>;
  /** True in CI. Live mode is refused outright (cicd.md §2, FF-08). */
  isCi?: boolean;
}

export interface ResolvedModes {
  readonly byVendor: Readonly<Record<ProviderVendor, ProviderMode>>;
  readonly anyLive: boolean;
}

/**
 * Resolve and validate the mode for every vendor at boot (AC-1).
 *
 * Live mode requires its credentials to be present; their absence fails boot
 * rather than falling back to mock (AC-2). A silent fallback is worse than a
 * crash: the system would appear to work while producing fabricated output.
 */
export function resolveProviderModes(options: ResolveModeOptions): ResolvedModes {
  const available = options.availableCredentials ?? new Set<string>();
  const byVendor = {} as Record<ProviderVendor, ProviderMode>;

  for (const vendor of PROVIDER_VENDORS) {
    const mode = providerModeSchema.parse(options.overrides?.[vendor] ?? options.defaultMode);

    if (mode === 'live') {
      // FF-08 — no standard suite may run live, and CI runs only standard
      // suites. Live work is a separate, manually dispatched workflow.
      if (options.isCi) {
        throw new ProviderModeError(
          `PROVIDER_MODE=live is refused for "${vendor}" in CI: no pipeline job may spend ` +
            `provider credit (cicd.md §2, FF-08).`,
        );
      }

      const missing = REQUIRED_LIVE_CREDENTIALS[vendor].filter((key) => !available.has(key));
      if (missing.length > 0) {
        // Names the keys, never their values.
        throw new ProviderModeError(
          `"${vendor}" is set to live but ${missing.join(', ')} ${
            missing.length === 1 ? 'is' : 'are'
          } absent. Refusing to fall back to mock: a silent fallback produces ` +
            `fabricated output that looks real.`,
        );
      }
    }

    byVendor[vendor] = mode;
  }

  return { byVendor, anyLive: Object.values(byVendor).some((m) => m === 'live') };
}

/**
 * AC-3 — the default is mock, and live requires an explicit setting.
 *
 * Expressed as a function rather than a constant so the rule is testable and so
 * no call site can "default" to live by omission.
 */
export const defaultProviderMode = (): ProviderMode => 'mock';

/** Vendors that would perform billable work in the given resolution. */
export const billableVendors = (resolved: ResolvedModes): ProviderVendor[] =>
  (Object.entries(resolved.byVendor) as [ProviderVendor, ProviderMode][])
    .filter(([vendor, mode]) => mode === 'live' && REQUIRED_LIVE_CREDENTIALS[vendor].length > 0)
    .map(([vendor]) => vendor);

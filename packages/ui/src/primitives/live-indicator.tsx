'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { ANIMATED_GLOW, GLOW_TOKENS } from '../tokens/scales';
import { prefersReducedMotion } from '../motion/motion';

/**
 * The live indicator — §9.4 (P18.05 AC-4).
 *
 * `glow-live` is the only animated glow and is **capped at one instance per
 * viewport region by the component API**, not by review. A second one inside
 * the same region throws, because two pulsing rings compete for exactly the
 * attention the first one was placed to capture.
 */

const LiveRegionContext = createContext<{ claimed: boolean } | null>(null);

export class LiveGlowBudgetError extends Error {
  constructor(region: string) {
    super(
      `§9.4: region "${region}" already contains a glow-live indicator. ` +
        `At most one per viewport region — a second competes for the attention the first exists to capture.`,
    );
    this.name = 'LiveGlowBudgetError';
  }
}

export interface LiveRegionProps {
  name: string;
  children?: ReactNode;
}

/** Declares a viewport region (topbar, rail, page header, card, drawer). */
export function LiveRegion({ name, children }: LiveRegionProps) {
  return (
    <LiveRegionContext.Provider value={{ claimed: false }}>
      <div className="vyra-live-region" data-region={name}>
        {children}
      </div>
    </LiveRegionContext.Provider>
  );
}

export interface LiveIndicatorProps {
  label: string;
  regionName?: string;
}

export function LiveIndicator({ label, regionName = 'unnamed' }: LiveIndicatorProps) {
  const region = useContext(LiveRegionContext);
  if (region) {
    if (region.claimed) throw new LiveGlowBudgetError(regionName);
    region.claimed = true;
  }

  // §9.4 / §10.4 — replaced by a static ring under reduced motion.
  const reduced = prefersReducedMotion();

  return (
    <span
      className="vyra-live-indicator"
      role="status"
      aria-label={label}
      data-glow={ANIMATED_GLOW}
      data-animated={!reduced}
      data-treatment={reduced ? 'static-ring' : 'pulsing'}
      style={{ boxShadow: GLOW_TOKENS[ANIMATED_GLOW] }}
    />
  );
}

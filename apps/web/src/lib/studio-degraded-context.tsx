'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * P22.11 AC-5, §22.1's `md` degraded mode — "read plus single-object
 * actions, boards and grids as lists, with the degradation stated rather
 * than silent." `ResponsiveShellGate` (P20.06) only ever refused below
 * `md` or rendered full content at `md` and above; this is the missing
 * middle state, added at the P22 composition layer (`SurfaceShell`) rather
 * than inside the P20 primitive itself (NG4 — no new primitive; this is a
 * plain React context, not a new design-system component family).
 */
const StudioDegradedContext = createContext(false);

export function StudioDegradedProvider({ degraded, children }: { degraded: boolean; children: ReactNode }) {
  return <StudioDegradedContext.Provider value={degraded}>{children}</StudioDegradedContext.Provider>;
}

/** `true` only for the Studio/Control surfaces at exactly the `md` breakpoint — never below (refused entirely) or above (full experience). */
export function useStudioDegraded(): boolean {
  return useContext(StudioDegradedContext);
}

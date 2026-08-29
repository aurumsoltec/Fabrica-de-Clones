/**
 * P24.06 AC-1 — per-screen client performance budgets against NFR-03
 * ("critical screen load < 3s under normal conditions"), measured to the
 * first meaningful region (PX §18.3, ASM-P24-02 — end-to-end staging
 * measurement stays P16.09's).
 *
 * The critical-screen set is named explicitly rather than implied: the
 * first screen an operator/client lands on for each surface, plus the two
 * screens PX names as the client's single required act (approval) and the
 * production floor's highest-traffic queue.
 */
export const CRITICAL_SCREENS = [
  { id: 'portal-dashboard', surface: 'portal', budgetMs: 3000 },
  { id: 'portal-content-item', surface: 'portal', budgetMs: 3000 }, // approval — §22.1's "approval on a phone"
  { id: 'studio-overview', surface: 'studio', budgetMs: 3000 },
  { id: 'studio-queue', surface: 'studio', budgetMs: 3000 },
  { id: 'control-status', surface: 'control', budgetMs: 3000 },
];

export function budgetFor(screenId) {
  return CRITICAL_SCREENS.find((s) => s.id === screenId)?.budgetMs;
}

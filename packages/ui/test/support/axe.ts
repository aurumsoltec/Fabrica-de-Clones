import axe from 'axe-core';

/**
 * §23.6.1 — "Automated axe assertions in component tests for every primitive
 * (zero serious/critical violations)."
 *
 * axe-core is driven directly rather than through a matcher package, so the
 * severity filter is explicit: `serious` and `critical` fail; `minor` and
 * `moderate` are reported but do not block, matching the stated contract.
 */
export interface AxeFinding {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: number;
}

export async function seriousAxeViolations(element: HTMLElement): Promise<AxeFinding[]> {
  const results = await axe.run(element, {
    // jsdom cannot compute colour, so contrast is verified by the token
    // contrast engine (P18.02) instead of here.
    rules: { 'color-contrast': { enabled: false } },
  });

  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length }));
}

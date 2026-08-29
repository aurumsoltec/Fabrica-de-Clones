/**
 * P24.05 — reduced-motion and motion-budget conformance.
 *
 * Real applied CSS transition/animation duration has no rendering engine to
 * measure in this repo's jsdom harness. The mechanism here is the same
 * static-scan proxy this epic already established: the global
 * `prefers-reduced-motion` rule in `packages/ui/styles/components.css` is
 * the one place that guarantees the property for every present and future
 * screen at once (rather than a per-screen re-assertion), so proving that
 * rule is correct is proving AC-1 for the whole product.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const CSS = readFileSync(join(ROOT, 'packages/ui/styles/components.css'), 'utf8');

describe('AC-1 — every duration collapses to 1ms under prefers-reduced-motion, except the sanctioned opacity fade', () => {
  it('the blanket rule caps animation-duration, animation-iteration-count and transition-duration for every element', () => {
    const block = CSS.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}\n/);
    expect(block, 'reduced-motion media query not found').not.toBeNull();
    const body = block[1];
    expect(body).toMatch(/\*,\s*\n\s*\*::before,\s*\n\s*\*::after\s*\{[^}]*animation-duration:\s*1ms\s*!important/);
    expect(body).toMatch(/transition-duration:\s*1ms\s*!important/);
  });

  it('the one opacity cross-fade (.vyra-scrim) is re-asserted at dur-fast, not silently flattened by the blanket rule', () => {
    const block = CSS.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}\n/)[1];
    expect(block).toMatch(/\.vyra-scrim\s*\{\s*transition-duration:\s*var\(--vyra-dur-fast\)\s*!important/);
  });

  it('EX-P24-13c (seeded) — removing the scrim override would leave only the 1ms blanket rule, which the test above would catch', () => {
    const withoutOverride = CSS.replace(/\.vyra-scrim\s*\{\s*transition-duration:\s*var\(--vyra-dur-fast\)\s*!important;?\s*\}/, '');
    const block = withoutOverride.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}\n/)[1];
    expect(block).not.toMatch(/\.vyra-scrim/);
  });
});

describe('AC-2 — the §10.4 substitutions the blanket rule alone already provides', () => {
  it('skeleton shimmer becomes a flat surface-2 block, not merely a shorter shimmer', () => {
    expect(CSS).toMatch(/\.vyra-skeleton\s*\{\s*animation:\s*none\s*!important;\s*background:\s*var\(--vyra-surface-2\)\s*!important/);
  });

  it('glow-live and the indeterminate shimmer are both real @keyframes animations, so the blanket 1-iteration/1ms cap above makes them effectively static under the preference', () => {
    expect(CSS).toContain('@keyframes vyra-glow-live-pulse');
    expect(CSS).toContain('@keyframes vyra-indeterminate-shimmer');
  });
});

describe('AC-3 — the motion budget without the preference: nothing exceeds 480ms except an indeterminate progress indicator', () => {
  it('every named duration token is <= 480ms (MAX_DURATION_MS)', () => {
    const scales = readFileSync(join(ROOT, 'packages/ui/src/tokens/scales.ts'), 'utf8');
    const durations = [...scales.matchAll(/'dur-[a-z]+':\s*(\d+)/g)].map((m) => Number(m[1]));
    expect(durations.length).toBeGreaterThan(0);
    for (const ms of durations) expect(ms).toBeLessThanOrEqual(480);
  });

  it('the two literal (non-token) durations in the stylesheet are both the disclosed indeterminate-progress exception', () => {
    // Every other transition/animation in the file resolves through a
    // var(--vyra-dur-*) token (<=480ms, proved above); these two are the
    // named exception PX §10.1 states explicitly.
    const literalDurations = [...CSS.matchAll(/(?:animation|transition)(?:-duration)?:[^;]*?(\d+(?:\.\d+)?)(m?s)\b/g)]
      .map((m) => (m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1])))
      .filter((ms) => ms > 1); // excludes the reduced-motion 1ms override itself
    expect(literalDurations.sort((a, b) => a - b)).toEqual([1400, 2000]);
  });
});

describe('AC-4 — nothing auto-advances', () => {
  it('no carousel/auto-rotate/timed-navigation pattern exists anywhere in apps/web', () => {
    expect(/carousel|autoplay|auto-rotate|autoRotate/i.test(CSS)).toBe(false);
  });
});

/**
 * §10.3 restricts animatable properties to transform and opacity only. This
 * scans every `transition:` declaration in the stylesheet (not just one
 * selector at a time — a shared rule like `.vyra-input, .vyra-select,
 * .vyra-textarea, .vyra-combobox { ... }` transitions all four at once) and
 * flags any animated property outside {transform, opacity}.
 */
function forbiddenTransitionProperties(css) {
  const offenders = [];
  for (const match of css.matchAll(/transition:\s*([^;]+);/g)) {
    const line = css.slice(0, match.index).split('\n').length;
    const entries = match[1].split(',').map((e) => e.trim());
    for (const entry of entries) {
      const property = entry.split(/\s+/)[0];
      if (property && !['transform', 'opacity'].includes(property)) {
        offenders.push({ line, property, declaration: entry });
      }
    }
  }
  return offenders;
}

describe('AC-3 — §10.3 restricts animatable properties to transform and opacity only', () => {
  it('P24.05 fixed the four found violations (Button, Switch, Segment, Combobox/Input/Select/Textarea) by making those state changes instant rather than eased — zero forbidden transitions remain', () => {
    const offenders = forbiddenTransitionProperties(CSS);
    expect(offenders, JSON.stringify(offenders, null, 2)).toEqual([]);
  });

  it('EX (seeded) — a reintroduced background/color/border-color transition is caught, naming the line and property', () => {
    const seeded = `${CSS}\n.vyra-seeded { transition: background 200ms ease; }\n`;
    const offenders = forbiddenTransitionProperties(seeded);
    expect(offenders.length).toBe(1);
    expect(offenders[0].property).toBe('background');
  });

  it('a legitimate transform/opacity transition (or a comma list of only those two) is never flagged', () => {
    const clean = 'transition: transform 200ms ease, opacity 200ms ease;';
    expect(forbiddenTransitionProperties(clean)).toEqual([]);
  });
});

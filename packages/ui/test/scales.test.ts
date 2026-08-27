import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ANIMATABLE_PROPERTIES,
  ANIMATED_GLOW,
  BLUR_MAX_PX,
  BORDER_WIDTH_PX,
  BREAKPOINTS,
  DENSITY_MODES,
  DENSITY_TOKENS,
  DURATION_TOKENS,
  EASING_TOKENS,
  ELEVATIONS,
  FLAT_ELEVATIONS,
  FORBIDDEN_ANIMATED_PROPERTIES,
  GLOW_TOKENS,
  GRID,
  LIST_REFLOW_MAX_ROWS,
  MAX_DURATION_MS,
  MOTION_INTENT_EASING,
  MOTION_PATTERNS,
  RADIUS_SCALE,
  REDUCED_MOTION_DURATION_MS,
  SANCTIONED_BLUR_SITES,
  SANCTIONED_GRADIENTS,
  SANCTIONED_INFINITE_ANIMATIONS,
  SHADOW_TOKENS,
  SPACING_SCALE,
  STACK_GAPS,
  STANDARD_LAYOUTS,
  TOUCH_TARGET_COARSE_MIN_PX,
  TOUCH_TARGET_MIN_PX,
  TYPE_ROLES,
  type TypeRoleName,
} from '../src/tokens/scales';
import { CONTRAST_MINIMUMS, checkContrast, contrastRatio, composite } from '../src/tokens/contrast';

/**
 * P18.03 typography · P18.04 spacing/grid/density · P18.05 radius/elevation ·
 * P18.06 motion. Values are asserted against VYRA_PRODUCT_EXPERIENCE.md, which
 * is the authority.
 */

const DOC = readFileSync(
  join(process.cwd(), 'docs', 'product', 'VYRA_PRODUCT_EXPERIENCE.md'),
  'utf8',
);

describe('P18.03 AC-1 — every §6.2 type role exists as an indivisible unit', () => {
  it('declares all 17 roles', () => {
    expect(Object.keys(TYPE_ROLES)).toHaveLength(17);
    expect(TYPE_ROLES).toHaveProperty('display-2xl');
    expect(TYPE_ROLES).toHaveProperty('mono-sm');
  });

  it.each([
    ['display-2xl', '72px', 1.0, '-0.04em', 620],
    ['metric-xl', '40px', 1.0, '-0.03em', 600],
    ['heading-xl', '28px', 1.15, '-0.02em', 600],
    ['body-md', '14px', 1.55, '0', 400],
    ['label-sm', '11px', 1.2, '0.06em', 600],
    ['mono-sm', '11px', 1.45, '0.02em', 400],
  ])('%s matches §6.2 verbatim', (name, size, line, tracking, weight) => {
    const r = TYPE_ROLES[name as TypeRoleName];
    expect(r.size).toBe(size);
    expect(r.line).toBe(line);
    expect(r.tracking).toBe(tracking);
    expect(r.weight).toBe(weight);
  });

  it('every role carries size, line, tracking and weight together', () => {
    for (const [name, role] of Object.entries(TYPE_ROLES)) {
      expect(role.size, name).toMatch(/^\d+px$/);
      expect(role.line, name).toBeGreaterThan(0);
      expect(role.tracking, name).toBeTruthy();
      expect(role.weight, name).toBeGreaterThanOrEqual(400);
    }
  });
});

describe('P18.03 AC-3 — PD-03: tabular figures are mandatory where §6.2 says', () => {
  it('every metric-* and mono-* role requires tabular figures', () => {
    for (const [name, role] of Object.entries(TYPE_ROLES)) {
      const mandatory = name.startsWith('metric-') || name.startsWith('mono-');
      expect(role.tabularFigures, `${name} tabular-figures flag`).toBe(mandatory);
    }
  });

  it('the document states the rule this encodes', () => {
    expect(DOC).toContain('font-variant-numeric: tabular-nums');
  });
});

describe('P18.04 AC-1 — the §7.1 spacing scale is the only source of length', () => {
  it('declares the 15 steps of §7.1, 4px-based', () => {
    expect(Object.keys(SPACING_SCALE)).toHaveLength(15);
    expect(SPACING_SCALE['space-0']).toBe(0);
    expect(SPACING_SCALE['space-5']).toBe(16);
    expect(SPACING_SCALE['space-7']).toBe(24);
    expect(SPACING_SCALE['space-14']).toBe(128);
  });

  it('§7.2 — exactly three stack gaps, because a fourth means wrong hierarchy', () => {
    expect(Object.values(STACK_GAPS)).toEqual(['space-5', 'space-8', 'space-10']);
  });
});

describe('P18.04 AC-2/AC-3 — breakpoints, grid and the seven layouts', () => {
  it('declares the seven §8.1 breakpoints once', () => {
    expect(Object.keys(BREAKPOINTS)).toEqual(['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl']);
    expect(BREAKPOINTS.lg).toBe(1024);
  });

  it('the §8.2 grid: 12 columns, 24/16px gutters, 1440 content, 760 reading', () => {
    expect(GRID).toEqual({
      columns: 12, gutterAtLg: 24, gutterBelowLg: 16, contentMax: 1440, readingColumnMax: 760,
    });
  });

  it('the seven §8.3 standard layouts are declared', () => {
    expect([...STANDARD_LAYOUTS]).toEqual([
      'L-dashboard', 'L-collection', 'L-object', 'L-workspace', 'L-focus', 'L-board', 'L-calendar',
    ]);
  });
});

describe('P18.04 AC-4/AC-5 — PD-08: density is data, not a code branch', () => {
  it('two modes exist as root-level token overrides', () => {
    expect([...DENSITY_MODES]).toEqual(['comfortable', 'compact']);
    for (const mode of DENSITY_MODES) {
      for (const key of ['control-h', 'row-h', 'row-h-compact', 'card-pad', 'stack-gap', 'font-body']) {
        expect(DENSITY_TOKENS[mode], `${mode}.${key}`).toHaveProperty(key);
      }
    }
  });

  it('compact is denser than comfortable in every dimension', () => {
    const px = (v: string) => Number.parseInt(v, 10);
    for (const key of ['control-h', 'row-h', 'card-pad', 'font-body'] as const) {
      expect(px(DENSITY_TOKENS.compact[key]!), key).toBeLessThan(
        px(DENSITY_TOKENS.comfortable[key]!),
      );
    }
  });

  it('AC-5 — control height meets the 24px touch minimum in BOTH modes', () => {
    for (const mode of DENSITY_MODES) {
      expect(
        Number.parseInt(DENSITY_TOKENS[mode]['control-h']!, 10),
        `${mode} control height`,
      ).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN_PX);
    }
  });

  it('AC-5 — the coarse-pointer minimum is the WCAG 2.5.8 enhanced target', () => {
    expect(TOUCH_TARGET_MIN_PX).toBe(24);
    expect(TOUCH_TARGET_COARSE_MIN_PX).toBe(44);
  });
});

describe('P18.05 — radius, border, elevation, glow, blur', () => {
  it('AC-1 — the seven §9.1 radius tokens', () => {
    expect(Object.keys(RADIUS_SCALE)).toHaveLength(7);
    expect(RADIUS_SCALE['radius-xs']).toBe(2);
    expect(RADIUS_SCALE['radius-2xl']).toBe(16);
    expect(RADIUS_SCALE['radius-full']).toBe(9999);
  });

  it('AC-2 — exactly one border weight is expressible', () => {
    expect(BORDER_WIDTH_PX).toBe(1);
  });

  it('AC-3 — e0..e2 carry NO shadow (PD-04)', () => {
    for (const level of FLAT_ELEVATIONS) {
      expect(ELEVATIONS[level]!.shadow, `${level} must be flat`).toBeNull();
    }
  });

  it('AC-3 — only floating levels carry a shadow', () => {
    expect(ELEVATIONS.e3!.shadow).toBe('shadow-3');
    expect(ELEVATIONS.e4!.shadow).toBe('shadow-4');
    expect(ELEVATIONS.e5!.scrim).toBe(true);
    expect(Object.keys(ELEVATIONS)).toHaveLength(5 + 1);
  });

  it('the two shadow definitions match §9.3 verbatim', () => {
    expect(SHADOW_TOKENS['shadow-3']).toBe(
      '0 6px 20px -6px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.4)',
    );
    expect(SHADOW_TOKENS['shadow-4']).toBe(
      '0 24px 64px -16px rgba(0,0,0,.70), 0 2px 8px rgba(0,0,0,.5)',
    );
  });

  it('AC-4 — exactly four glows, no fifth is expressible', () => {
    expect(Object.keys(GLOW_TOKENS).sort()).toEqual(
      ['glow-accent', 'glow-danger', 'glow-focus', 'glow-live'].sort(),
    );
  });

  it('AC-4 — glow-live is the only animated glow', () => {
    expect(ANIMATED_GLOW).toBe('glow-live');
    expect(SANCTIONED_INFINITE_ANIMATIONS).toContain('glow-live');
  });

  it('AC-5 — blur is capped at 8px and has exactly two sanctioned sites', () => {
    expect(BLUR_MAX_PX).toBe(8);
    expect([...SANCTIONED_BLUR_SITES]).toEqual(['modal-scrim', 'media-control-scrim']);
  });

  it('§5.6 — exactly two gradients are sanctioned', () => {
    expect(Object.keys(SANCTIONED_GRADIENTS)).toHaveLength(2);
  });
});

describe('P18.06 — motion', () => {
  it('AC-1 — six durations and four easings', () => {
    expect(Object.keys(DURATION_TOKENS)).toHaveLength(6);
    expect(Object.keys(EASING_TOKENS)).toHaveLength(4);
  });

  it('AC-1 — nothing exceeds 480ms', () => {
    for (const [name, ms] of Object.entries(DURATION_TOKENS)) {
      expect(ms, name).toBeLessThanOrEqual(MAX_DURATION_MS);
    }
  });

  it('AC-1 — enter/exit/move/drop map to their prescribed easing', () => {
    expect(MOTION_INTENT_EASING).toEqual({
      enter: 'ease-enter', exit: 'ease-exit', move: 'ease-move', drop: 'ease-drop',
    });
    for (const easing of Object.values(MOTION_INTENT_EASING)) {
      expect(EASING_TOKENS).toHaveProperty(easing);
    }
  });

  it('AC-2 — only transform and opacity are animatable', () => {
    expect([...ANIMATABLE_PROPERTIES]).toEqual(['transform', 'opacity']);
    for (const forbidden of ['height', 'width', 'top', 'left', 'box-shadow', 'filter']) {
      expect(FORBIDDEN_ANIMATED_PROPERTIES).toContain(forbidden);
    }
  });

  it('AC-3 — the eight §10.5 motion patterns exist', () => {
    expect([...MOTION_PATTERNS]).toEqual([
      'reveal', 'drawer', 'dialog', 'state-change',
      'value-change', 'live', 'drag', 'list-reflow',
    ]);
  });

  it('AC-3 — list reflow is capped at 24 rows', () => {
    expect(LIST_REFLOW_MAX_ROWS).toBe(24);
  });

  it('AC-4 — reduced motion collapses duration to 1ms', () => {
    expect(REDUCED_MOTION_DURATION_MS).toBe(1);
  });

  it('AC-5 — only two indicators may animate infinitely', () => {
    expect([...SANCTIONED_INFINITE_ANIMATIONS]).toEqual(['glow-live', 'indeterminate-progress']);
  });
});

describe('P18.02 AC-4 — contrast conformance (§5.5)', () => {
  it('the carbon theme, which §4.2 makes canonical, is fully conformant', () => {
    const failures = checkContrast('dark');
    expect(
      failures,
      failures.map((f) => `${f.foreground} on ${f.background} = ${f.actual} (min ${f.minimum})`).join('\n'),
    ).toEqual([]);
  });

  it('computes WCAG contrast correctly on known pairs', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 1);
    expect(contrastRatio('#000000', '#000000')).toBeCloseTo(1, 5);
  });

  it('composites an alpha token over its background before measuring', () => {
    // border-subtle is white at 6%; on near-black it is a very dark grey, not white.
    const composited = composite('rgba(255,255,255,0.06)', '#08090A');
    expect(composited).not.toBe('#ffffff');
    expect(relativeLuminanceIsLow(composited)).toBe(true);
  });

  it('enforces the §5.5 minimums as written', () => {
    expect(CONTRAST_MINIMUMS.bodyText).toBe(4.5);
    expect(CONTRAST_MINIMUMS.displayText).toBe(3);
    expect(CONTRAST_MINIMUMS.focusRingAgainstNeighbours).toBe(3);
  });

  it('runs without a browser', () => {
    expect('document' in globalThis).toBe(false);
  });
});

/** Helper kept local: a composited 6% white must land in the dark end. */
function relativeLuminanceIsLow(colour: string): boolean {
  const value = Number.parseInt(colour.slice(1, 3), 16);
  return value < 64;
}

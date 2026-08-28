import { SEMANTIC_CSS_VARS } from './css';
import { SEMANTIC_TOKENS, type SemanticTokenName } from './semantics';

/**
 * Tailwind preset (P18.01 AC-3).
 *
 * "The preset **removes** Tailwind's default colour, spacing, radius and shadow
 *  scales so an unsanctioned utility does not exist to be typed."
 *
 * This is the difference between a design system and a style guide: `bg-red-500`
 * must not resolve, rather than merely being discouraged in review.
 */

const colorEntries = (Object.keys(SEMANTIC_TOKENS) as SemanticTokenName[]).reduce<
  Record<string, string>
>((acc, name) => {
  acc[name] = SEMANTIC_CSS_VARS[name];
  return acc;
}, {});

export const vyraTailwindPreset = {
  theme: {
    // `colors` (not `extend.colors`) REPLACES Tailwind's palette entirely.
    // slate/red/blue/... simply do not exist after this.
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      inherit: 'inherit',
      ...colorEntries,
    },
    // P18.04 owns the spacing scale; declared here so Tailwind's default
    // 0.5..96 scale is gone from the first commit rather than after it has
    // been used.
    spacing: {
      0: '0px',
      px: '1px',
      1: 'var(--vyra-space-1)',
      2: 'var(--vyra-space-2)',
      3: 'var(--vyra-space-3)',
      4: 'var(--vyra-space-4)',
      5: 'var(--vyra-space-5)',
      6: 'var(--vyra-space-6)',
      8: 'var(--vyra-space-8)',
      10: 'var(--vyra-space-10)',
      12: 'var(--vyra-space-12)',
      16: 'var(--vyra-space-16)',
    },
    borderRadius: {
      none: '0px',
      sm: 'var(--vyra-radius-sm)',
      md: 'var(--vyra-radius-md)',
      lg: 'var(--vyra-radius-lg)',
      full: '9999px',
    },
    // §4.3 — one border weight only. A 2px edge is an indicator, not a border.
    borderWidth: {
      0: '0px',
      DEFAULT: '1px',
    },
    // §9.3 — only e3/e4 float; e0-e2 carry no shadow at all. The two
    // composited values below are the only shadows the spec defines, so the
    // preset's keys match `SHADOW_TOKENS` (`scales.ts`) exactly rather than a
    // placeholder 1/2/3 index that had no third value to point at (P15.01).
    boxShadow: {
      none: 'none',
      3: 'var(--vyra-shadow-3)',
      4: 'var(--vyra-shadow-4)',
    },
    fontFamily: {
      sans: ['var(--vyra-font-sans)'],
      mono: ['var(--vyra-font-mono)'],
    },
  },
} as const;

export default vyraTailwindPreset;

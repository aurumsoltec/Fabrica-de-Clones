import type { ComponentType, SVGProps } from 'react';
import { createElement } from 'react';

/**
 * Iconography over Lucide — `VYRA_PRODUCT_EXPERIENCE.md` §11 (P18.07).
 *
 * Screens never import a Lucide icon directly (AC-3): they consume the semantic
 * wrappers here. That keeps the icon vocabulary reviewable, keeps stroke weight
 * and size consistent, and means swapping the icon set later is one file rather
 * than a sweep.
 */

/** §11.1 — four sizes with prescribed stroke weights. No fifth is expressible. */
export const ICON_SIZES = {
  14: { size: 14, stroke: 1.5 },
  16: { size: 16, stroke: 1.5 },
  20: { size: 20, stroke: 1.75 },
  24: { size: 24, stroke: 2 },
} as const;

export type IconSize = keyof typeof ICON_SIZES;
export const ICON_SIZE_VALUES = [14, 16, 20, 24] as const;

export type LucideLike = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

export interface IconProps {
  /** The Lucide component, supplied by a wrapper in this package. */
  glyph: LucideLike;
  size?: IconSize;
  /**
   * Accessible name. Omit for a decorative icon, which is then `aria-hidden`
   * (AC-4) — an icon that repeats adjacent text is noise to a screen reader.
   */
  label?: string;
  className?: string;
}

/**
 * Base icon.
 *
 * Colour is **not** a prop (AC-2): icons inherit `currentColor`, so they take
 * the colour of the text they sit with. A coloured icon is only reachable
 * through a semantic wrapper that carries meaning, such as status or channel.
 */
export function Icon({ glyph, size = 16, label, className }: IconProps) {
  const { size: px, stroke } = ICON_SIZES[size];
  const decorative = label === undefined;

  return createElement(glyph, {
    width: px,
    height: px,
    strokeWidth: stroke,
    // currentColor is Lucide's default; stated explicitly so a future change
    // to the library cannot silently introduce a hard-coded colour.
    color: 'currentColor',
    focusable: 'false',
    'aria-hidden': decorative ? true : undefined,
    role: decorative ? undefined : 'img',
    'aria-label': label,
    className,
    ...(decorative ? {} : {}),
  } as SVGProps<SVGSVGElement>);
}

import {
  ArrowRight, BarChart3, Eye, EyeOff, Lock, Mail, ShieldCheck, Sparkles, SquarePlay,
} from 'lucide-react';
import { createElement } from 'react';
import type { LucideLike } from './icon';

/**
 * Pre-auth iconography — §31.1 (the login / MFA surfaces).
 *
 * Exported as a **record of glyphs**, exactly as `nav-glyphs.tsx` does, rather
 * than as a wrapper component each: a login field's mail icon carries no
 * semantics that a wrapper would encode (§11.2 — a wrapper exists to make a
 * *coloured* icon legitimate, and every one of these is `currentColor`). The
 * screen renders them through the `Icon` primitive, so stroke weight and the
 * four sanctioned sizes still hold, and `apps/web` still never imports Lucide
 * (P18.07 AC-3, asserted in `conformance.dom.test.tsx`).
 */
export const AUTH_ICONS: Readonly<Record<string, LucideLike>> = {
  email: Mail,
  password: Lock,
  reveal: Eye,
  conceal: EyeOff,
  secure: ShieldCheck,
  submit: ArrowRight,

  // §31.1's three value propositions, in order.
  'benefit-generate': Sparkles,
  'benefit-edit': SquarePlay,
  'benefit-measure': BarChart3,
};

export type AuthIconName = keyof typeof AUTH_ICONS;

/**
 * The pre-auth VYRA lockup — mark plus wordmark.
 *
 * §11.5 keeps the mark monochrome, never gradient-filled and never paired with
 * a wordmark **inside product chrome**; the pre-auth screens are not product
 * chrome (there is no shell yet, and §31.1 is the one place the brand is
 * presented rather than merely identified), which is what makes the lockup
 * legitimate here and nowhere else. The constraint that does still bind is
 * monochrome: the mark takes a single flat `currentColor`, so there is no
 * gradient prop to reach for — `VyraMark` (§11.5, product chrome) is untouched
 * and remains the only mark the shell knows about.
 */
export interface VyraLockupProps {
  /**
   * Accessible name. Omit for a decorative lockup, which is then `aria-hidden`
   * — the same rule `Icon` follows, and for the same reason: a lockup that
   * repeats adjacent text is noise. The card's lockup sits directly above an
   * `<h1>` reading "Entrar na VYRA", so it is decorative; the story column's
   * is the one that actually names the brand.
   */
  label?: string;
  className?: string;
}

export function VyraLockup({ label, className }: VyraLockupProps) {
  const decorative = label === undefined;
  return createElement(
    'span',
    {
      className: ['vyra-auth-lockup', className].filter(Boolean).join(' '),
      role: decorative ? undefined : 'img',
      'aria-label': label,
      'aria-hidden': decorative ? true : undefined,
    },
    createElement(
      'svg',
      {
        className: 'vyra-auth-lockup-mark',
        viewBox: '0 0 39 37',
        fill: 'none',
        focusable: 'false',
        'aria-hidden': true,
      },
      // Traced from the reference by green-channel occupancy, row by row, at
      // 5x. The left stroke is a constant-width band that converges to a point
      // at the bottom; the right one is a concave dart whose inner edge turns
      // back on itself at mid-height — that notch is the mark, and a plain "V"
      // of two straight arms (the earlier pass) does not read as it.
      // Both take the same flat `currentColor`: the reference samples #71C264
      // and #70BE5D, i.e. one green, which is §11.5's monochrome rule holding.
      createElement('path', { d: 'M0 2H10L24 30L19 37L14 30Z', fill: 'currentColor' }),
      createElement('path', { d: 'M28 2H39L26.5 25L22 14Z', fill: 'currentColor' }),
    ),
    createElement('span', { className: 'vyra-auth-lockup-word', 'aria-hidden': true }, 'VYRA'),
  );
}

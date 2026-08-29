import {
  AlertTriangle, Ban, Bell, Check, CircleDashed, CircleDot, Clock, Loader,
  Facebook, Instagram, Linkedin, Youtube, Music2,
  type LucideIcon,
} from 'lucide-react';
import { createElement } from 'react';
import { Icon, ICON_SIZE_VALUES, type IconSize } from './icon';

/**
 * Semantic icon wrappers — §11 (P18.07 AC-2, AC-3).
 *
 * Screens consume these, never Lucide directly. A wrapper carries *meaning*,
 * which is what makes a coloured icon legitimate: `StatusIcon` is coloured
 * because the colour says something, and §5.2 pairs it with a distinct shape
 * and a text label so colour is never the only channel.
 */

/** §5.2 — every status has a distinct shape, so greyscale still reads. */
export const STATUS_ICON_SHAPES = {
  terminal: CircleDot,      // filled dot
  in_flight: Loader,        // ring
  waiting_human: Clock,     // half
  blocked: Ban,             // square-ish
  failed: AlertTriangle,    // triangle
  neutral: CircleDashed,
  success: Check,
} as const;

export type StatusKind = keyof typeof STATUS_ICON_SHAPES;

/** Status → semantic colour token. Colour accompanies shape, never replaces it. */
export const STATUS_ICON_TOKEN: Readonly<Record<StatusKind, string>> = {
  terminal: 'status-neutral-text',
  in_flight: 'status-active-text',
  waiting_human: 'status-warning-text',
  blocked: 'status-danger-text',
  failed: 'status-danger-text',
  neutral: 'status-neutral-text',
  success: 'status-success-text',
};

export interface StatusIconProps {
  kind: StatusKind;
  /** Required: §5.2 forbids colour as the only channel. */
  label: string;
  size?: IconSize;
}

/**
 * A status icon is coloured *and* shaped *and* labelled.
 *
 * `label` is required rather than optional, so a status conveyed by colour
 * alone is not expressible through this component.
 */
export function StatusIcon({ kind, label, size = 16 }: StatusIconProps) {
  return createElement(
    'span',
    {
      className: `vyra-status-icon vyra-text-${STATUS_ICON_TOKEN[kind]}`,
      'data-status': kind,
    },
    createElement(Icon, { glyph: STATUS_ICON_SHAPES[kind] as LucideIcon, size, label }),
  );
}

/** §11.4 — the five channel marks are the only third-party logos. */
export const CHANNEL_MARKS = {
  instagram: Instagram,
  tiktok: Music2, // Lucide ships no TikTok glyph; Music2 is the sanctioned stand-in.
  youtube: Youtube,
  linkedin: Linkedin,
  facebook: Facebook,
} as const;

export type ChannelName = keyof typeof CHANNEL_MARKS;

/** §11.4 — never below 16px. */
export const CHANNEL_MARK_MIN_SIZE: IconSize = 16;

export interface ChannelMarkProps {
  channel: ChannelName;
  label: string;
  size?: Extract<IconSize, 16 | 20 | 24>;
  /**
   * Only when the mark identifies a data series does it take its fixed viz
   * colour (§11.4). At rest it is monochrome `text-secondary`.
   */
  identifiesSeries?: boolean;
}

export function ChannelMark({ channel, label, size = 16, identifiesSeries = false }: ChannelMarkProps) {
  if ((size as number) < (CHANNEL_MARK_MIN_SIZE as number)) {
    throw new Error(`§11.4: a channel mark never renders below ${CHANNEL_MARK_MIN_SIZE}px`);
  }
  return createElement(
    'span',
    {
      className: identifiesSeries
        ? `vyra-channel-mark vyra-viz-${channel}`
        : 'vyra-channel-mark vyra-text-text-secondary',
      'data-channel': channel,
      // §11.4 — never inside a filled chip.
      'data-chip': 'false',
    },
    createElement(Icon, { glyph: CHANNEL_MARKS[channel] as LucideIcon, size, label }),
  );
}

/**
 * §11.5 — the VYRA mark.
 *
 * Monochrome, never animated, never gradient-filled, and never paired with a
 * wordmark inside product chrome. There is deliberately no `animated` or
 * `gradient` prop: the constraint is enforced by the absence of the API.
 */
export interface VyraMarkProps {
  /** `topbar` renders text-primary; `auth` renders accent-solid (§11.5). */
  context: 'topbar' | 'auth';
  label?: string;
}

export function VyraMark({ context, label = 'VYRA' }: VyraMarkProps) {
  return createElement(
    'span',
    {
      className:
        context === 'auth'
          ? 'vyra-mark vyra-text-accent-solid'
          : 'vyra-mark vyra-text-text-primary',
      role: 'img',
      'aria-label': label,
      'data-mark-context': context,
    },
  );
}

/**
 * The notification bell — §3.4 (P20.04). Decorative: the button already
 * carries its own `aria-label` (unread count or "notifications"), so the
 * glyph needs no label of its own.
 */
export function BellGlyph() {
  return createElement(Icon, { glyph: Bell as LucideIcon, size: 20 });
}

/** Exported for the conformance harness (P18.16). */
export const SEMANTIC_ICON_EXPORTS = ['StatusIcon', 'ChannelMark', 'VyraMark', 'BellGlyph'] as const;
export { ICON_SIZE_VALUES };

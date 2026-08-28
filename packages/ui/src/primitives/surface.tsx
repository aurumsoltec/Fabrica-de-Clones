'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { ELEVATIONS, RADIUS_SCALE, type RadiusTokenName } from '../tokens/scales';

/**
 * Surface primitives — `VYRA_PRODUCT_EXPERIENCE.md` §15 (P18.10).
 *
 * §15.5 makes the *default* a plain `Section` on `bg-base` with no card at all.
 * The cheap path is the correct one: a card is a deliberate act of grouping, not
 * the ambient container, which is what stops a screen becoming a grid of boxes.
 */

/** §15.2 — five variants and no sixth. */
export const CARD_VARIANTS = ['panel', 'metric', 'object', 'action', 'inset'] as const;
export type CardVariant = (typeof CARD_VARIANTS)[number];

/** §15.4 — maximum nesting depth. */
export const MAX_CARD_DEPTH = 2;

const CardDepthContext = createContext(0);

export class CardNestingError extends Error {
  constructor(depth: number) {
    super(
      `§15.4: card nesting reached depth ${depth}; the maximum is ${MAX_CARD_DEPTH}. ` +
        `At depth 3 the grouping is doing the work a Section should do.`,
    );
    this.name = 'CardNestingError';
  }
}

/**
 * §9.1 concentric-nesting rule, implemented once here rather than repeated by
 * hand at every call site (P18.05 AC-1).
 *
 * inner radius = outer radius − padding, floored at `radius-sm`. Mismatched
 * corners read as a template; concentric ones read as intent.
 */
export function concentricRadius(outer: RadiusTokenName, paddingPx: number): number {
  return Math.max(RADIUS_SCALE['radius-sm'], RADIUS_SCALE[outer] - paddingPx);
}

export interface CardProps {
  variant?: CardVariant;
  /** §15.1 — optional eyebrow, rendered `label-sm`, uppercase, tertiary. */
  eyebrow?: string;
  title?: string;
  /** §15.1 — optional divider between header and body. */
  divider?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
  /**
   * §15.4 — a card inside a card is permitted only when the inner element is
   * independently navigable or actionable. Declaring it is what makes the
   * exception reviewable instead of accidental.
   */
  independentlyActionable?: boolean;
  className?: string;
}

/**
 * §15.1 card anatomy, as one composition.
 *
 * Padding comes from `--vyra-card-pad`, which the density system overrides
 * (P18.04 AC-4), so the card is written once and both densities fall out.
 */
export function Card({
  variant = 'panel',
  eyebrow,
  title,
  divider = false,
  children,
  footer,
  independentlyActionable = false,
  className,
}: CardProps) {
  const parentDepth = useContext(CardDepthContext);
  const depth = parentDepth + 1;

  if (depth > MAX_CARD_DEPTH) throw new CardNestingError(depth);
  if (depth === MAX_CARD_DEPTH && !independentlyActionable) {
    throw new Error(
      '§15.4: a card inside a card is permitted only when the inner element is ' +
        'independently navigable or actionable. Set independentlyActionable, or use a Section.',
    );
  }

  // §15.4 — at depth 2 the inner surface steps one level and drops shadow
  // entirely. e1/e2 carry no shadow anyway (§9.3), which is the point.
  const elevation = depth === 2 ? 'e1' : 'e2';

  return (
    <CardDepthContext.Provider value={depth}>
      <section
        className={['vyra-card', `vyra-card-${variant}`, className].filter(Boolean).join(' ')}
        data-variant={variant}
        data-depth={depth}
        data-elevation={elevation}
        data-shadow={ELEVATIONS[elevation]!.shadow ?? 'none'}
      >
        {eyebrow !== undefined && (
          <p className="vyra-card-eyebrow vyra-type-label-sm" data-eyebrow>
            {eyebrow}
          </p>
        )}
        {title !== undefined && <h3 className="vyra-card-title vyra-type-heading-md">{title}</h3>}
        {divider && <hr className="vyra-card-divider" data-divider />}
        <div className="vyra-card-body">{children}</div>
        {footer !== undefined && <div className="vyra-card-footer">{footer}</div>}
      </section>
    </CardDepthContext.Provider>
  );
}

export interface ActionCardProps extends Omit<CardProps, 'variant' | 'children'> {
  children?: ReactNode;
  /**
   * §15.2 — an action card exposes **exactly one** primary button.
   *
   * Singular by type, so a second is a type error rather than a review
   * comment. §4.5's accent budget says a region with two primary actions has
   * the wrong primary action.
   */
  primaryAction: ReactNode;
  secondaryActions?: ReactNode;
}

export function ActionCard({ primaryAction, secondaryActions, ...rest }: ActionCardProps) {
  return (
    <Card
      {...rest}
      variant="action"
      footer={
        <div className="vyra-card-actions" data-primary-count={1}>
          {secondaryActions}
          {primaryAction}
        </div>
      }
    />
  );
}

export interface MetricCardProps extends Omit<CardProps, 'variant' | 'children'> {
  /** §15.3 — the single metric. A second of equal weight is refused. */
  value: string;
  delta?: ReactNode;
  sparkline?: ReactNode;
  footnote?: string;
}

/** §15.3 — the metric card. `metric-xl`, tabular, one metric only. */
export function MetricCard({ value, delta, sparkline, footnote, ...rest }: MetricCardProps) {
  return (
    <Card {...rest} variant="metric">
      <p className="vyra-metric-value vyra-type-metric-xl" data-tabular="true">
        {value}
      </p>
      {delta !== undefined && <div className="vyra-metric-delta">{delta}</div>}
      {sparkline !== undefined && (
        <div className="vyra-metric-sparkline" data-sparkline-height="40">
          {sparkline}
        </div>
      )}
      {footnote !== undefined && (
        <p className="vyra-metric-footnote vyra-type-body-sm">{footnote}</p>
      )}
    </Card>
  );
}

export interface SectionProps {
  eyebrow?: string;
  heading?: string;
  divider?: boolean;
  children?: ReactNode;
  className?: string;
}

/**
 * §15.5 — the default grouping.
 *
 * Eyebrow, heading, divider, content, directly on `bg-base`. No card, no
 * border, no shadow. A Section does not increase card depth, so content inside
 * it is free to use a card at depth 1.
 */
export function Section({ eyebrow, heading, divider = true, children, className }: SectionProps) {
  return (
    <section
      className={['vyra-section', className].filter(Boolean).join(' ')}
      data-surface="bg-base"
      data-card="false"
    >
      {eyebrow !== undefined && (
        <p className="vyra-section-eyebrow vyra-type-label-sm" data-eyebrow>
          {eyebrow}
        </p>
      )}
      {heading !== undefined && (
        <h2 className="vyra-section-heading vyra-type-heading-lg">{heading}</h2>
      )}
      {divider && <hr className="vyra-section-divider" data-divider />}
      <div className="vyra-section-body">{children}</div>
    </section>
  );
}

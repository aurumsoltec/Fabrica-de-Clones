import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ActionCard, CARD_VARIANTS, Card, CardNestingError, MAX_CARD_DEPTH,
  MetricCard, Section, concentricRadius,
} from '../src/primitives/surface';

/** P18.10 — surface primitives and the card-nesting rule (§15). */

describe('AC-1 — the §15.1 card anatomy is one composition', () => {
  it('renders eyebrow, title, divider, body and footer', () => {
    render(
      <Card eyebrow="Usage" title="This cycle" divider footer={<span>footer</span>}>
        body
      </Card>,
    );
    expect(screen.getByText('Usage')).toHaveAttribute('data-eyebrow');
    expect(screen.getByRole('heading', { name: 'This cycle' })).toBeInTheDocument();
    expect(screen.getByText('body')).toBeInTheDocument();
    expect(screen.getByText('footer')).toBeInTheDocument();
  });

  it('the eyebrow uses label-sm, per §15.1', () => {
    render(<Card eyebrow="Usage">x</Card>);
    expect(screen.getByText('Usage').className).toContain('label-sm');
  });

  it('omits optional parts when not supplied', () => {
    const { container } = render(<Card>only body</Card>);
    expect(container.querySelector('[data-eyebrow]')).toBeNull();
    expect(container.querySelector('[data-divider]')).toBeNull();
  });
});

describe('AC-2 — five variants and no sixth', () => {
  it('declares exactly the §15.2 set', () => {
    expect([...CARD_VARIANTS]).toEqual(['panel', 'metric', 'object', 'action', 'inset']);
  });

  it('an action card exposes exactly one primary button by API', () => {
    render(
      <ActionCard title="Connect" primaryAction={<button type="button">Connect</button>} />,
    );
    const actions = screen.getByRole('button', { name: 'Connect' }).parentElement!;
    expect(actions).toHaveAttribute('data-primary-count', '1');
  });
});

describe('AC-3 — the metric card (§15.3)', () => {
  it('renders a tabular metric-xl value with optional delta, sparkline and footnote', () => {
    render(
      <MetricCard
        eyebrow="Minutes"
        value="1,284"
        delta={<span>+12%</span>}
        sparkline={<svg />}
        footnote="vs last cycle"
      />,
    );
    const value = screen.getByText('1,284');
    expect(value.className).toContain('metric-xl');
    expect(value).toHaveAttribute('data-tabular', 'true');
    expect(screen.getByText('+12%')).toBeInTheDocument();
    expect(screen.getByText('vs last cycle')).toBeInTheDocument();
  });

  it('the sparkline slot is 40px, per §15.3', () => {
    const { container } = render(<MetricCard value="1" sparkline={<svg />} />);
    expect(container.querySelector('[data-sparkline-height]')).toHaveAttribute(
      'data-sparkline-height', '40',
    );
  });

  it('exposes one value slot, so a second metric of equal weight is not expressible', () => {
    const { container } = render(<MetricCard value="1" />);
    expect(container.querySelectorAll('.vyra-metric-value')).toHaveLength(1);
  });
});

describe('AC-4 — the nesting rule (§15.4)', () => {
  it('permits depth 1', () => {
    render(<Card title="outer">x</Card>);
    expect(screen.getByRole('heading', { name: 'outer' })).toBeInTheDocument();
  });

  it('permits depth 2 only when the inner card is independently actionable', () => {
    render(
      <Card title="outer">
        <Card title="inner" independentlyActionable>
          x
        </Card>
      </Card>,
    );
    expect(screen.getByRole('heading', { name: 'inner' })).toBeInTheDocument();
  });

  it('refuses depth 2 when the inner card is decorative nesting', () => {
    expect(() =>
      render(
        <Card title="outer">
          <Card title="inner">x</Card>
        </Card>,
      ),
    ).toThrow(/independently navigable or actionable/);
  });

  it('at depth 2 the inner surface steps one level and drops shadow', () => {
    const { container } = render(
      <Card title="outer">
        <Card title="inner" independentlyActionable>
          x
        </Card>
      </Card>,
    );
    const inner = container.querySelectorAll('[data-depth="2"]')[0]!;
    expect(inner).toHaveAttribute('data-elevation', 'e1');
    expect(inner).toHaveAttribute('data-shadow', 'none');
  });

  it('depth 3 fails', () => {
    expect(() =>
      render(
        <Card title="a">
          <Card title="b" independentlyActionable>
            <Card title="c" independentlyActionable>
              x
            </Card>
          </Card>
        </Card>,
      ),
    ).toThrow(CardNestingError);
  });

  it('the maximum depth is 2', () => {
    expect(MAX_CARD_DEPTH).toBe(2);
  });

  it('a Section does not consume nesting depth', () => {
    render(
      <Section heading="Group">
        <Card title="inside a section">x</Card>
      </Section>,
    );
    expect(screen.getByRole('heading', { name: 'inside a section' })).toBeInTheDocument();
  });
});

describe('AC-5 — Section is the default, so the cheap path is the correct one', () => {
  it('renders directly on bg-base with no card', () => {
    const { container } = render(
      <Section eyebrow="Overview" heading="Your cycle">
        body
      </Section>,
    );
    const section = container.querySelector('.vyra-section')!;
    expect(section).toHaveAttribute('data-surface', 'bg-base');
    expect(section).toHaveAttribute('data-card', 'false');
  });

  it('renders eyebrow, heading, divider and content (§15.5)', () => {
    const { container } = render(
      <Section eyebrow="Overview" heading="Your cycle">
        body
      </Section>,
    );
    expect(screen.getByText('Overview')).toHaveAttribute('data-eyebrow');
    expect(screen.getByRole('heading', { name: 'Your cycle' })).toBeInTheDocument();
    expect(container.querySelector('[data-divider]')).not.toBeNull();
    expect(screen.getByText('body')).toBeInTheDocument();
  });
});

describe('P18.05 AC-1 — the concentric radius rule is implemented once', () => {
  it('inner radius = outer − padding', () => {
    // radius-2xl (16) with 8px padding -> 8
    expect(concentricRadius('radius-2xl', 8)).toBe(8);
    // radius-xl (12) with 4px padding -> 8
    expect(concentricRadius('radius-xl', 4)).toBe(8);
  });

  it('floors at radius-sm rather than going square', () => {
    expect(concentricRadius('radius-md', 20)).toBe(4);
    expect(concentricRadius('radius-xs', 100)).toBe(4);
  });
});

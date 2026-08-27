import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  BREAKPOINTS, Button, DENSITY_MODES, DENSITY_TOKENS, DensityProvider, GRID,
  Grid, LAYOUT_COMPONENTS, ReadingColumn, STANDARD_LAYOUTS, ScrollRegion,
  TOUCH_TARGET_MIN_PX,
} from '../src/index';
import { seriousAxeViolations } from './support/axe';

/** P18.04 — spacing, grid, breakpoint and density (§8). */

describe('AC-3 — the §8.2 grid and the seven §8.3 layouts', () => {
  it('the grid carries 12 columns, both gutters and the content max', () => {
    const { container } = render(<Grid>x</Grid>);
    const grid = container.querySelector('.vyra-grid')!;
    expect(grid).toHaveAttribute('data-columns', String(GRID.columns));
    expect(grid).toHaveAttribute('data-gutter-lg', '24');
    expect(grid).toHaveAttribute('data-gutter-base', '16');
    expect(grid).toHaveAttribute('data-content-max', '1440');
    expect(grid).toHaveAttribute('data-align', 'left');
  });

  it('the reading column is capped at 760px', () => {
    const { container } = render(<ReadingColumn>text</ReadingColumn>);
    expect(container.querySelector('.vyra-reading-column')).toHaveAttribute(
      'data-reading-max', '760',
    );
  });

  it('all seven layouts exist as components', () => {
    expect(Object.keys(LAYOUT_COMPONENTS).sort()).toEqual([...STANDARD_LAYOUTS].sort());
  });

  it.each([...STANDARD_LAYOUTS])('%s renders with a main region', (name) => {
    const Layout = LAYOUT_COMPONENTS[name];
    render(<Layout>content</Layout>);
    expect(screen.getByRole('main')).toHaveTextContent('content');
  });

  it('a layout renders its optional regions only when supplied', () => {
    const LObjectLayout = LAYOUT_COMPONENTS['L-object'];
    const { container, rerender } = render(<LObjectLayout>c</LObjectLayout>);
    expect(container.querySelector('header')).toBeNull();

    rerender(
      <LObjectLayout header={<span>h</span>} aside={<span>a</span>}>
        c
      </LObjectLayout>,
    );
    expect(container.querySelector('header')).not.toBeNull();
    expect(container.querySelector('aside')).not.toBeNull();
  });
});

describe('AC-2 — breakpoints are declared once', () => {
  it('the seven §8.1 breakpoints', () => {
    expect(Object.keys(BREAKPOINTS)).toHaveLength(7);
    expect(BREAKPOINTS.md).toBe(768);
  });

  it('no layout component re-spells a media query', () => {
    const source = readFileSync(join(process.cwd(), 'packages/ui/src/layout/layout.tsx'), 'utf8');
    expect(source).not.toMatch(/@media\s*\(/);
  });
});

describe('AC-4 — density is data, not a component branch', () => {
  it('sets a root-level attribute rather than branching', () => {
    const { container } = render(
      <DensityProvider mode="compact">
        <Button>Go</Button>
      </DensityProvider>,
    );
    expect(container.querySelector('.vyra-density')).toHaveAttribute('data-density', 'compact');
  });

  it('the control renders identically in both modes — tokens differ, not markup', () => {
    const { container: a } = render(
      <DensityProvider mode="comfortable"><Button>Go</Button></DensityProvider>,
    );
    const { container: b } = render(
      <DensityProvider mode="compact"><Button>Go</Button></DensityProvider>,
    );
    const strip = (html: string) => html.replace(/data-density="[a-z]+"/, '');
    expect(strip(a.innerHTML)).toBe(strip(b.innerHTML));
  });
});

describe('AC-5 — touch targets in both density modes (WCAG 2.5.8)', () => {
  it.each([...DENSITY_MODES])('%s control height meets the 24px minimum', (mode) => {
    expect(Number.parseInt(DENSITY_TOKENS[mode]['control-h']!, 10)).toBeGreaterThanOrEqual(
      TOUCH_TARGET_MIN_PX,
    );
  });

  it('row heights also clear the minimum in both modes', () => {
    for (const mode of DENSITY_MODES) {
      expect(Number.parseInt(DENSITY_TOKENS[mode]['row-h']!, 10)).toBeGreaterThanOrEqual(
        TOUCH_TARGET_MIN_PX,
      );
    }
  });
});

describe('AC-6 — the §8.4 layout invariants', () => {
  it('the page body never scrolls horizontally', () => {
    for (const name of STANDARD_LAYOUTS) {
      const Layout = LAYOUT_COMPONENTS[name];
      const { container, unmount } = render(<Layout>c</Layout>);
      expect(container.querySelector('[data-layout]'), name).toHaveAttribute(
        'data-overflow-x', 'hidden',
      );
      unmount();
    }
  });

  it('a wide region scrolls inside its own container with an edge affordance', () => {
    render(<ScrollRegion label="Pipeline board">wide</ScrollRegion>);
    const region = screen.getByRole('region', { name: 'Pipeline board' });
    expect(region).toHaveAttribute('data-scroll', 'x');
    expect(region).toHaveAttribute('data-edge-affordance', 'true');
  });

  it('the scroll region is keyboard-focusable, so it can actually be scrolled', async () => {
    const user = userEvent.setup();
    render(<ScrollRegion label="Pipeline board">wide</ScrollRegion>);
    await user.tab();
    expect(screen.getByRole('region', { name: 'Pipeline board' })).toHaveFocus();
  });

  it('the scroll region has no serious or critical axe violation', async () => {
    const { container } = render(<ScrollRegion label="Pipeline board">wide</ScrollRegion>);
    expect(await seriousAxeViolations(container)).toEqual([]);
  }, 30_000);
});

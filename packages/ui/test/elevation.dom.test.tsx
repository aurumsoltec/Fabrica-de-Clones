import { mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ANIMATED_GLOW, GLOW_TOKENS, INDICATOR_TOKENS, LiveGlowBudgetError,
  LiveIndicator, LiveRegion,
} from '../src/index';
import { analyzeTokens } from '../../../scripts/fitness/lib/token-lint.mjs';
import { setReducedMotion } from './support/setup';

/** P18.05 — radius, border, elevation and glow (§9). */

const ROOT = process.cwd();
const temporary: string[] = [];
afterEach(() => { while (temporary.length) rmSync(temporary.pop()!, { recursive: true, force: true }); });

const seed = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'vyra-elev-'));
  temporary.push(root);
  mkdirSync(join(root, 'packages/ui/src/tokens'), { recursive: true });
  for (const f of ['primitives.ts', 'scales.ts']) {
    cpSync(join(ROOT, 'packages/ui/src/tokens', f), join(root, 'packages/ui/src/tokens', f));
  }
  for (const [rel, contents] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, contents);
  }
  return root;
};

describe('AC-2 — one border weight; the two 2px edges are indicators', () => {
  it('a 2px border in a component is red', () => {
    const root = seed({ 'packages/ui/src/primitives/X.tsx': 'const s = { border: "2px solid red" };' });
    const found = analyzeTokens(root).filter((v) => v.rule === 'border-weight');
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toContain('one weight');
  });

  it('a 1px border passes', () => {
    const root = seed({ 'packages/ui/src/primitives/X.tsx': 'const s = { border: "1px solid" };' });
    expect(analyzeTokens(root).filter((v) => v.rule === 'border-weight')).toEqual([]);
  });

  it('the two exceptions are named indicator tokens, not border tokens', () => {
    expect(Object.keys(INDICATOR_TOKENS).sort()).toEqual(['indicator-focus-w', 'indicator-rail-w']);
    expect(INDICATOR_TOKENS['indicator-rail-w']).toBe('2px');
    // A line that names an indicator is permitted to be 2px.
    const root = seed({
      'packages/ui/src/primitives/Rail.tsx': 'const s = { borderLeft: "2px solid var(--vyra-indicator-rail-w)" };',
    });
    expect(analyzeTokens(root).filter((v) => v.rule === 'border-weight')).toEqual([]);
  });
});

describe('AC-4 — glow-live is capped at one per viewport region by the API', () => {
  it('renders one live indicator in a region', () => {
    render(
      <LiveRegion name="page-header">
        <LiveIndicator label="Rendering" regionName="page-header" />
      </LiveRegion>,
    );
    expect(screen.getByRole('status', { name: 'Rendering' })).toBeInTheDocument();
  });

  it('a second indicator in the same region throws', () => {
    expect(() =>
      render(
        <LiveRegion name="page-header">
          <LiveIndicator label="A" regionName="page-header" />
          <LiveIndicator label="B" regionName="page-header" />
        </LiveRegion>,
      ),
    ).toThrow(LiveGlowBudgetError);
  });

  it('two separate regions may each have one', () => {
    render(
      <>
        <LiveRegion name="topbar"><LiveIndicator label="A" regionName="topbar" /></LiveRegion>
        <LiveRegion name="drawer"><LiveIndicator label="B" regionName="drawer" /></LiveRegion>
      </>,
    );
    expect(screen.getByRole('status', { name: 'A' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'B' })).toBeInTheDocument();
  });

  it('uses the only sanctioned animated glow', () => {
    expect(ANIMATED_GLOW).toBe('glow-live');
    render(<LiveRegion name="r"><LiveIndicator label="Live" /></LiveRegion>);
    expect(screen.getByRole('status')).toHaveAttribute('data-glow', 'glow-live');
  });

  it('degrades to a static ring under prefers-reduced-motion (§10.4)', () => {
    setReducedMotion(true);
    render(<LiveRegion name="r"><LiveIndicator label="Live" /></LiveRegion>);
    const node = screen.getByRole('status');
    expect(node).toHaveAttribute('data-animated', 'false');
    expect(node).toHaveAttribute('data-treatment', 'static-ring');
  });

  it('pulses when motion is permitted', () => {
    render(<LiveRegion name="r"><LiveIndicator label="Live" /></LiveRegion>);
    expect(screen.getByRole('status')).toHaveAttribute('data-treatment', 'pulsing');
  });

  it('exactly four glows exist and glow-live is one of them', () => {
    expect(Object.keys(GLOW_TOKENS)).toHaveLength(4);
    expect(GLOW_TOKENS[ANIMATED_GLOW]).toBeTruthy();
  });
});

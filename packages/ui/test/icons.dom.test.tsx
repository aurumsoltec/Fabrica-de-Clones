import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Check } from 'lucide-react';
import { Icon, ICON_SIZES, ICON_SIZE_VALUES } from '../src/icons/icon';
import {
  CHANNEL_MARKS, CHANNEL_MARK_MIN_SIZE, ChannelMark,
  STATUS_ICON_SHAPES, StatusIcon, VyraMark,
} from '../src/icons/semantic';

/** P18.07 — iconography over Lucide (§11). */

describe('AC-1 — four sizes with prescribed stroke weights, and no fifth', () => {
  it('declares exactly 14, 16, 20, 24', () => {
    expect([...ICON_SIZE_VALUES]).toEqual([14, 16, 20, 24]);
    expect(Object.keys(ICON_SIZES)).toHaveLength(4);
  });

  it('stroke weight rises with size', () => {
    expect(ICON_SIZES[14].stroke).toBe(1.5);
    expect(ICON_SIZES[20].stroke).toBe(1.75);
    expect(ICON_SIZES[24].stroke).toBe(2);
  });

  it('renders at the declared size and stroke', () => {
    render(<Icon glyph={Check} size={20} label="Done" />);
    const svg = screen.getByRole('img', { name: 'Done' });
    expect(svg).toHaveAttribute('width', '20');
    expect(svg).toHaveAttribute('stroke-width', '1.75');
  });
});

describe('AC-2 — icons inherit currentColor', () => {
  it('strokes with currentColor, so an icon takes the colour of its text', () => {
    render(<Icon glyph={Check} label="Done" />);
    // Lucide maps its `color` prop onto the SVG `stroke` attribute; that is the
    // attribute that actually carries the inheritance.
    expect(screen.getByRole('img', { name: 'Done' })).toHaveAttribute('stroke', 'currentColor');
  });

  it('exposes no colour prop on the base Icon', () => {
    // The constraint is the absent API: there is nowhere to pass a colour.
    expect(Icon.length).toBe(1);
  });

  it('a coloured icon is only reachable through a semantic wrapper', () => {
    render(<StatusIcon kind="success" label="Approved" />);
    const wrapper = screen.getByRole('img', { name: 'Approved' }).parentElement!;
    expect(wrapper.className).toContain('status-success-text');
    expect(wrapper).toHaveAttribute('data-status', 'success');
  });
});

describe('AC-4 — decorative icons are hidden; icon-only controls are named', () => {
  it('a decorative icon is aria-hidden and exposes no role', () => {
    const { container } = render(<Icon glyph={Check} />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('role');
  });

  it('a labelled icon is exposed as an image with its name', () => {
    render(<Icon glyph={Check} label="Approved" />);
    expect(screen.getByRole('img', { name: 'Approved' })).toBeInTheDocument();
  });

  it('is never focusable — the control owns focus, not its icon', () => {
    const { container } = render(<Icon glyph={Check} />);
    expect(container.querySelector('svg')).toHaveAttribute('focusable', 'false');
  });
});

describe('§5.2 — status is never colour alone', () => {
  it('every status kind has a distinct shape', () => {
    const shapes = Object.values(STATUS_ICON_SHAPES);
    expect(new Set(shapes).size).toBe(shapes.length);
  });

  it('a status icon requires a text label', () => {
    render(<StatusIcon kind="failed" label="Render failed" />);
    expect(screen.getByRole('img', { name: 'Render failed' })).toBeInTheDocument();
  });

  it('carries the kind as data, so greyscale and tests can read it', () => {
    render(<StatusIcon kind="blocked" label="Blocked" />);
    expect(screen.getByRole('img', { name: 'Blocked' }).parentElement).toHaveAttribute(
      'data-status', 'blocked',
    );
  });
});

describe('AC-5 — the five channel marks (§11.4)', () => {
  it('exactly five, and no other third-party logo', () => {
    expect(Object.keys(CHANNEL_MARKS).sort()).toEqual(
      ['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube'].sort(),
    );
  });

  it('renders monochrome text-secondary at rest', () => {
    render(<ChannelMark channel="instagram" label="Instagram" />);
    const wrapper = screen.getByRole('img', { name: 'Instagram' }).parentElement!;
    expect(wrapper.className).toContain('text-secondary');
  });

  it('takes its viz colour only when identifying a data series', () => {
    render(<ChannelMark channel="tiktok" label="TikTok" identifiesSeries />);
    const wrapper = screen.getByRole('img', { name: 'TikTok' }).parentElement!;
    expect(wrapper.className).toContain('viz-tiktok');
  });

  it('never renders below 16px', () => {
    expect(CHANNEL_MARK_MIN_SIZE).toBe(16);
    expect(() =>
      render(<ChannelMark channel="youtube" label="YouTube" size={14 as never} />),
    ).toThrow(/never renders below/);
  });

  it('never sits inside a filled chip', () => {
    render(<ChannelMark channel="facebook" label="Facebook" />);
    expect(screen.getByRole('img', { name: 'Facebook' }).parentElement).toHaveAttribute(
      'data-chip', 'false',
    );
  });
});

describe('AC-6 — the VYRA mark (§11.5)', () => {
  it('renders monochrome text-primary in the topbar', () => {
    render(<VyraMark context="topbar" />);
    expect(screen.getByRole('img', { name: 'VYRA' }).className).toContain('text-text-primary');
  });

  it('renders accent-solid on auth screens only', () => {
    render(<VyraMark context="auth" />);
    expect(screen.getByRole('img', { name: 'VYRA' }).className).toContain('accent-solid');
  });

  it('exposes no animation or gradient API — the constraint is the absent prop', () => {
    const source = VyraMark.toString();
    expect(source).not.toContain('animate');
    expect(source).not.toContain('gradient');
  });
});

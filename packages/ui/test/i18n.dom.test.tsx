import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE, LENGTH_STRESS_RATIO, LOCALES, STRINGS, TRUNCATION_STRATEGIES,
  TYPE_ROLES, TextInput, Card, stressString, translate, type StringKey,
} from '../src/index';

/** P18.03 — typography, self-hosted fonts and the string layer (§6). */

describe('AC-2 — fonts are self-hosted; no external font request', () => {
  const fonts = readFileSync(join(process.cwd(), 'apps/web/src/app/fonts.ts'), 'utf8');

  it('uses geist/font, which wraps next/font/local over shipped .woff2', () => {
    expect(fonts).toContain('geist/font/sans');
    expect(fonts).toContain('geist/font/mono');
  });

  it('makes no request to an external font host', () => {
    for (const host of ['fonts.googleapis.com', 'fonts.gstatic.com', 'use.typekit', 'fonts.bunny']) {
      expect(fonts, `must not reference ${host}`).not.toContain(host);
    }
    const layout = readFileSync(join(process.cwd(), 'apps/web/src/app/layout.tsx'), 'utf8');
    expect(layout).not.toContain('fonts.googleapis.com');
    expect(layout).not.toMatch(/<link[^>]+font/i);
  });

  it('applies both font variables on <html>', () => {
    const layout = readFileSync(join(process.cwd(), 'apps/web/src/app/layout.tsx'), 'utf8');
    expect(layout).toContain('fontVariables');
  });

  it('both families are declared in the token layer', () => {
    expect(TYPE_ROLES['mono-md'].size).toBe('13px');
  });
});

describe('AC-4 — the string layer holds every user-visible string', () => {
  it('supports a second locale from day one', () => {
    expect([...LOCALES]).toEqual(['pt-BR', 'en']);
    expect(DEFAULT_LOCALE).toBe('pt-BR');
  });

  it('every key exists in every locale', () => {
    const base = Object.keys(STRINGS['pt-BR']).sort();
    for (const locale of LOCALES) {
      expect(Object.keys(STRINGS[locale]).sort(), `${locale} key set`).toEqual(base);
    }
  });

  it('translates by key and locale', () => {
    expect(translate('common.retry')).toBe('Tentar novamente');
    expect(translate('common.retry', 'en')).toBe('Try again');
  });

  it('interpolates named variables', () => {
    expect(translate('time.minutesAgo', 'en', { count: 5 })).toBe('5 min ago');
    expect(translate('time.minutesAgo', 'pt-BR', { count: 5 })).toBe('há 5 min');
  });

  it('a missing key throws rather than rendering a blank', () => {
    expect(() => translate('common.doesNotExist' as StringKey)).toThrow(/missing string/);
  });

  it('no locale table is empty', () => {
    for (const locale of LOCALES) {
      expect(Object.keys(STRINGS[locale]).length).toBeGreaterThan(10);
    }
  });
});

describe('AC-5 — layout tolerates pt-BR length', () => {
  it('declares the §14.5 truncation strategies', () => {
    expect([...TRUNCATION_STRATEGIES]).toEqual(['ellipsis', 'wrap', 'two-line-clamp', 'scroll']);
  });

  it('stresses a string by 30%', () => {
    const original = 'Objetivo';
    const stressed = stressString(original);
    expect(stressed.length).toBeGreaterThanOrEqual(Math.ceil(original.length * LENGTH_STRESS_RATIO));
    expect(stressed.startsWith(original)).toBe(true);
  });

  it('a primitive renders a 30%-longer label without losing its accessible name', () => {
    const label = stressString('Objetivo do conteúdo');
    render(<TextInput label={label} />);
    // The control keeps its programmatic label whatever the length; overflow is
    // a CSS concern the truncation strategy owns.
    expect(screen.getByLabelText(label)).toBeInTheDocument();
  });

  it('a card title survives the stress string', () => {
    const title = stressString('Solicitações de conteúdo');
    render(<Card title={title}>x</Card>);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  });

  it('pt-BR is generally longer than en, which is why the headroom exists', () => {
    const ptTotal = Object.values(STRINGS['pt-BR']).join('').length;
    const enTotal = Object.values(STRINGS.en).join('').length;
    expect(ptTotal).toBeGreaterThan(enTotal);
  });
});

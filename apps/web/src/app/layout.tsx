import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { OverlayProvider, ToastProvider } from '@vyra/ui';
import { fontVariables } from './fonts';
import { THEME_COOKIE_NAME } from '../lib/session';
import './globals.css';

/**
 * Root layout — apps/web, architecture.md §2.1 (Next.js App Router, ADR-0003).
 *
 * P15.01 wires the design system in: `@vyra/ui`'s generated tokens and
 * hand-authored component stylesheet, loaded once here, never by an
 * individual screen.
 *
 * Theme (AC-2, PX §4.6): "explicit user choice -> prefers-color-scheme ->
 * dark". The explicit choice is read from a cookie *here*, server-side,
 * before first paint — `data-theme` is only set on `<html>` when that cookie
 * names one; when it does not, the attribute is simply absent and
 * `tokens.css`'s `@media (prefers-color-scheme: light)` block (guarded to
 * apply only when no `data-theme` is present) resolves the fallback chain
 * on its own, with dark as `:root`'s bare default. No client-side theme
 * script runs, so there is no flash to correct.
 */
export const metadata = {
  title: 'VYRA',
  description: 'VYRA web process.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const explicitTheme = jar.get(THEME_COOKIE_NAME)?.value;
  const themeAttr = explicitTheme === 'dark' || explicitTheme === 'light' ? explicitTheme : undefined;

  return (
    // §6.4 / OQ-PX-01 — pt-BR is authored; the string layer supports a second
    // locale from day one, so `lang` comes from the resolved locale later.
    <html lang="pt-BR" className={fontVariables} data-theme={themeAttr}>
      <body>
        {/*
          P21.04/P21.09 — the first screens in this app to use a real
          `Overlay`/toast: mounted once here (P18.11/P18.09's intended shape)
          rather than per-screen, so "no stacking" (§16.2) and the toast
          stack limit (§17.1) hold app-wide, not just within one route.
          `ToastProvider` already renders its own `ToastViewport`/
          `LiveRegionAnnouncer` internally — not duplicated here.
        */}
        <OverlayProvider>
          <ToastProvider>{children}</ToastProvider>
        </OverlayProvider>
      </body>
    </html>
  );
}

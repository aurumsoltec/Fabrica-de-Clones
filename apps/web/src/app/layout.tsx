import type { ReactNode } from 'react';
import { fontVariables } from './fonts';
import './globals.css';

/**
 * Root layout — apps/web, architecture.md §2.1 (Next.js App Router, ADR-0003).
 *
 * P15.01 wires the design system in: `@vyra/ui`'s generated tokens and
 * hand-authored component stylesheet, loaded once here, never by an
 * individual screen. `data-theme="dark"` is the platform default
 * (VYRA_PRODUCT_EXPERIENCE.md §4.6); a surface or the account menu may
 * override it, never a per-screen literal. Product chrome itself (the app
 * shell, navigation, route groups) is P15.02 — this file stays the process
 * root, not a surface.
 */
export const metadata = {
  title: 'VYRA',
  description: 'VYRA web process.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // §6.4 / OQ-PX-01 — pt-BR is authored; the string layer supports a second
    // locale from day one, so `lang` comes from the resolved locale later.
    <html lang="pt-BR" className={fontVariables} data-theme="dark">
      <body>{children}</body>
    </html>
  );
}

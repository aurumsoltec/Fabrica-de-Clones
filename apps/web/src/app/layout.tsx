import type { ReactNode } from 'react';
import { fontVariables } from './fonts';

/**
 * Root layout — apps/web, architecture.md §2.1 (Next.js App Router, ADR-0003).
 *
 * Process shell only (P1.02 AC-4). No design system, no Tailwind, no shadcn/ui
 * primitives and no product chrome: `packages/ui` is vendored and owned by
 * P18, and the Portal / Studio / Control surfaces are P15 onward. Adding any of
 * that here would anticipate those epics.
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

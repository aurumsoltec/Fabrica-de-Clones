import {
  LayoutDashboard, KanbanSquare, Library, CalendarDays, LineChart, CreditCard,
  Fingerprint, ShieldCheck, UserCog, Activity, Users, ClipboardList, FileText,
  ListChecks, BookOpen, Waypoints, Mic, Send, Building2, Wallet, Coins,
  HeartPulse, Plug, ScrollText, Lock,
} from 'lucide-react';
import type { LucideLike } from './icon';

/**
 * Navigation-rail glyphs, keyed by `RouteManifestEntry.id` — P24 real-browser
 * finding.
 *
 * `route-manifest.ts`'s `PORTAL_IA`/`STUDIO_IA`/`CONTROL_IA` declared every
 * entry's `icon` field as optional and never populated it. That was invisible
 * to every jsdom test (the accessibility tree still has the link, its label
 * and its `href` with no glyph at all) and only surfaced in a real browser:
 * `NavRail`'s collapsed state (the default at the `lg` breakpoint,
 * `responsive-shell.tsx` AC-1/EX-P20-15) renders an icon *or nothing* — never
 * the label — so an icon-less collapsed rail is a column of empty, invisible
 * hit targets. This is the one place `packages/ui`'s shell layer imports
 * Lucide directly (P18.07 AC-3 exempts `icons/`), so `route-manifest.ts`
 * itself still only ever consumes this semantic layer, never Lucide.
 */
export const NAV_ICONS: Readonly<Record<string, LucideLike>> = {
  'portal-dashboard': LayoutDashboard,
  'portal-content': KanbanSquare,
  'portal-library': Library,
  'portal-calendar': CalendarDays,
  'portal-performance': LineChart,
  'portal-plan': CreditCard,
  'portal-twin': Fingerprint,
  'portal-consent': ShieldCheck,
  'portal-profile': UserCog,

  'studio-overview': Activity,
  'studio-clients': Users,
  'studio-client': Users,
  'studio-requests': ClipboardList,
  'studio-script': FileText,
  'studio-queue': ListChecks,
  'studio-qa': ShieldCheck,
  'studio-knowledge': BookOpen,
  'studio-knowledge-trace': Waypoints,
  'studio-twins': Fingerprint,
  'studio-voices': Mic,
  'studio-calendar': CalendarDays,
  'studio-publishing': Send,
  'studio-performance': LineChart,

  'control-status': Activity,
  'control-tenants': Building2,
  'control-users': UserCog,
  'control-plans': Wallet,
  'control-usage': Coins,
  'control-costs': LineChart,
  'control-providers': HeartPulse,
  'control-integrations': Plug,
  'control-audit': ScrollText,
  'control-security': Lock,
};

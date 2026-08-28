/**
 * Placeholder index route.
 *
 * Deliberately not a product screen: it renders the process identity only, so
 * that `apps/web` is a real bootable Next.js process without anticipating the
 * Portal, Studio or Control surfaces (P15+) or the design system (P18).
 *
 * `routeGuard` (P15.22/FF-17): never actually renders for a real visitor —
 * `middleware.ts` redirects every request to `/` (authenticated or not)
 * before this executes — but is declared `public` per FF-17 AC-1's "every
 * registered route declares a guard", matching what it would show if reached.
 */
export const routeGuard = { access: 'public' };

export default function Page() {
  return <main>VYRA web process. No product surface is mounted yet.</main>;
}

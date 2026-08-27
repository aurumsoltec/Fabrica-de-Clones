import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';

/**
 * Self-hosted variable fonts — §6.1 (P18.03 AC-2).
 *
 * `geist/font/*` wraps `next/font/local` over `.woff2` files shipped inside the
 * package, so the browser makes **no external font request**: the files are
 * served from our own origin, subset and preloaded by Next.
 *
 * That matters beyond performance. An external font host sees every page view,
 * which is a third-party data flow the product does not need and did not
 * disclose.
 */
export const fontSans = GeistSans;
export const fontMono = GeistMono;

/** Applied on <html> so `--vyra-font-sans` / `-mono` resolve everywhere. */
export const fontVariables = `${GeistSans.variable} ${GeistMono.variable}`;

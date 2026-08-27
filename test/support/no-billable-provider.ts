/**
 * FF-08 — "No billable provider call in CI" (P4.09).
 *
 * `cicd.md` §2: "PROVIDER_MODE=mock is forced in CI. No job may hold live
 * HeyGen, ElevenLabs, LLM, Meta or TikTok credentials. No standard suite may
 * consume real provider credit."
 *
 * This is a vitest setup file, so it applies to the whole standard suite rather
 * than to whichever test remembered to opt in (AC-3). It does two things:
 *
 *  1. asserts the suite is not configured for live mode (AC-1);
 *  2. makes an outbound call to a provider host **fail the run** instead of
 *     succeeding quietly (AC-2).
 */

/** Hosts that would cost money or leak data if reached from a test. */
const PROVIDER_HOST_PATTERNS = [
  /(^|\.)heygen\.com$/i,
  /(^|\.)elevenlabs\.io$/i,
  /(^|\.)openai\.com$/i,
  /(^|\.)deepseek\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)graph\.facebook\.com$/i,
  /(^|\.)tiktokapis\.com$/i,
  /(^|\.)tiktok\.com$/i,
  /(^|\.)amazonaws\.com$/i,
];

export class BillableProviderCallError extends Error {
  constructor(url: string) {
    super(
      `FF-08: the standard suite attempted an outbound call to "${url}". ` +
        `No standard suite may consume provider credit (cicd.md §2). ` +
        `Use the deterministic mocks from @vyra/providers.`,
    );
    this.name = 'BillableProviderCallError';
  }
}

export const isProviderHost = (hostname: string): boolean =>
  PROVIDER_HOST_PATTERNS.some((pattern) => pattern.test(hostname));

// ── AC-1 — the suite must not be configured for live mode ──────────────────
if (process.env.PROVIDER_MODE && process.env.PROVIDER_MODE !== 'mock') {
  throw new Error(
    `FF-08: the standard suite refuses to run with PROVIDER_MODE=` +
      `${process.env.PROVIDER_MODE}. Only "mock" is permitted (cicd.md §2).`,
  );
}
// Force it, so a suite that reads the value sees mock even if nothing set it.
process.env.PROVIDER_MODE = 'mock';

// ── AC-2 — an outbound provider call fails the run ─────────────────────────
const realFetch = globalThis.fetch;

type FetchArgs = Parameters<typeof fetch>;

globalThis.fetch = (async (...args: FetchArgs) => {
  const [input] = args;
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : (input as { url: string }).url;

  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    // Not an absolute URL; nothing to police.
    return realFetch(...args);
  }

  if (isProviderHost(hostname)) throw new BillableProviderCallError(url);

  return realFetch(...args);
}) as typeof fetch;

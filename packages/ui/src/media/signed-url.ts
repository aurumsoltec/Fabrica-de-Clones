/**
 * The signed-URL contract — `security-architecture.md` §6 (P19.05 AC-2, AC-3).
 *
 * "Delivery via CloudFront signed URLs with a short TTL." The player never
 * receives a bucket URL and never mints a signed one itself (NG2) — it only
 * validates the shape of what it is given and schedules a refresh through a
 * callback the caller owns.
 */

export interface SignedMediaSource {
  readonly url: string;
  /** ISO 8601 — when the signature stops being valid. */
  readonly expiresAt: string;
}

/**
 * CloudFront signed URLs carry `Signature` and `Key-Pair-Id` (canned policy
 * also carries `Expires`; custom policy carries `Policy` instead) as query
 * parameters. A bare S3/object URL carries neither, and a bucket host
 * (`*.s3.amazonaws.com`, `s3://`, `*.s3-*.amazonaws.com`) is refused
 * regardless of query string — CloudFront is the only sanctioned path.
 */
export function isSignedMediaUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (/(^|\.)s3[.-][a-z0-9-]*\.amazonaws\.com$/i.test(parsed.hostname) || parsed.hostname === 's3.amazonaws.com') {
    return false;
  }

  const params = parsed.searchParams;
  const hasSignature = params.has('Signature') && params.has('Key-Pair-Id');
  return hasSignature;
}

export class BareBucketUrlError extends Error {
  constructor(url: string) {
    super(
      `security-architecture.md §6: "${url}" is not a CloudFront signed URL. ` +
        `The media primitive never renders a bucket or public object URL.`,
    );
    this.name = 'BareBucketUrlError';
  }
}

/** Seconds until the configured refresh margin is reached; negative once past it. */
export function secondsUntilRefresh(source: SignedMediaSource, refreshMarginSeconds: number, now = new Date()): number {
  const expiresMs = new Date(source.expiresAt).getTime();
  const refreshAtMs = expiresMs - refreshMarginSeconds * 1000;
  return (refreshAtMs - now.getTime()) / 1000;
}

export const DEFAULT_REFRESH_MARGIN_SECONDS = 60;

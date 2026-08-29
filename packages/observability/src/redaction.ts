/**
 * The redaction layer (P16.07 AC-2, FF-20) — `observability.md` §1's
 * never-logged list: tokens, secrets, full audio, private documents,
 * complete prompts, raw model output containing client content, password
 * hashes, and (added by `security-architecture.md` §10) signed URLs.
 *
 * Two independent mechanisms, because a single one covers neither case
 * completely:
 *
 * - **Name-based**: a field whose *key* looks credential- or content-shaped
 *   is redacted regardless of what it holds. This is `logger.ts`'s original
 *   P1.05 mechanism, widened here with the P16.07 categories.
 * - **Shape-based**: a *value* that looks like a bearer token, a JWT, an
 *   Argon2id hash or a signed-URL query string is redacted even under an
 *   unexpected key name, because a field can be sensitive without being
 *   named accurately by the call site that logged it.
 *
 * Neither mechanism attempts to classify prose as "a prompt" or "a document"
 * by content — that would be a content classifier, not a fitness function.
 * Long free-text values are instead bounded by length (AC-3: request/response
 * bodies and other wholesale text blobs are never logged wholesale), which
 * catches exactly the shape of leak `observability.md` §1 names without
 * guessing at meaning.
 */

export const REDACTED = '[redacted]';
const TRUNCATED_SUFFIX = '…[truncated]';

/** Field names whose values are never printed, at any level. */
const REDACTED_KEYS =
  /(pass(word|wd)?|secret|token|api[_-]?key|apikey|authorization|credential|cookie|session|private[_-]?key|prompt|document|transcript|audio|raw[_-]?output|model[_-]?output|signed[_-]?url|signedurl|request[_-]?body|response[_-]?body|requestbody|responsebody)/i;

/** Value shapes that are redacted regardless of the key that carries them. */
const SENSITIVE_VALUE_PATTERNS: RegExp[] = [
  // Argon2 family hash — security-architecture.md §1.
  /^\$argon2(id|i|d)\$/,
  // Bearer/JWT-shaped credential.
  /^Bearer\s+\S+/i,
  /^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/,
  // A signed/presigned URL query string (CloudFront or S3 shape).
  /[?&](Signature|X-Amz-Signature|Policy|Key-Pair-Id|X-Amz-Credential)=/i,
  // Common vendor secret-key shapes (same family FF-19's gitleaks scan
  // watches for at commit time; catching them at log time too is
  // defense-in-depth, not a duplicate of FF-19's job).
  /^sk-[A-Za-z0-9_-]{10,}/,
  /^AKIA[A-Z0-9]{12,}/,
  /^gh[pousr]_[A-Za-z0-9]{20,}/,
];

/**
 * A string this long is a payload, not a log field, regardless of its name —
 * a document, a complete prompt or raw model output would all exceed this
 * long before an operational field legitimately would (AC-3).
 */
const MAX_VALUE_LENGTH = 512;

function redactString(value: string): string {
  if (SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value))) return REDACTED;
  if (value.length > MAX_VALUE_LENGTH) return `${value.slice(0, MAX_VALUE_LENGTH)}${TRUNCATED_SUFFIX}`;
  return value;
}

export type RedactableFields = Record<string, unknown>;

/**
 * Recursively redact `fields`. Exported directly (not only through the
 * logger) so FF-20's unit tests exercise the mechanism itself, and so a
 * caller that must hand a payload to a non-logging sink (e.g. a notification
 * body, ADR-0027 AC-5) can reuse the same rule rather than re-deriving it.
 */
export function redact(fields: RedactableFields, depth = 0): RedactableFields {
  if (depth > 4) return {};
  const out: RedactableFields = {};

  for (const [key, value] of Object.entries(fields)) {
    if (REDACTED_KEYS.test(key)) {
      out[key] = REDACTED;
      continue;
    }
    if (value instanceof Error) {
      // Name and message only — a stack trace is vendor-shaped detail that
      // must not travel with a routine log line.
      out[key] = { name: value.name, message: redactString(value.message) };
      continue;
    }
    if (typeof value === 'string') {
      out[key] = redactString(value);
      continue;
    }
    if (Array.isArray(value)) {
      out[key] = value.map((entry) =>
        entry && typeof entry === 'object' && !(entry instanceof Date)
          ? redact(entry as RedactableFields, depth + 1)
          : typeof entry === 'string'
            ? redactString(entry)
            : entry,
      );
      continue;
    }
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      out[key] = redact(value as RedactableFields, depth + 1);
      continue;
    }
    out[key] = value;
  }
  return out;
}

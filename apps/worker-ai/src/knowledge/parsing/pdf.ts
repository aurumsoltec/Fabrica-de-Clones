import { inflateSync } from 'node:zlib';
import type { KnowledgeFailureReason } from '@vyra/contracts';

/**
 * Minimal PDF text extraction (P9.02).
 *
 * `knowledge-engine.md` §1, §2. This is a deliberately small, bounded
 * extractor — not a full PDF renderer — sufficient to pull text-showing
 * operators out of a PDF's content streams: find `stream ... endstream`
 * objects, inflate the `FlateDecode` ones (Node's built-in `zlib`, no new
 * dependency), and scan the decoded content for `(...) Tj` / `[...] TJ`
 * text-showing operators.
 *
 * `knowledge-engine.md` §5's "no active content" is structural here, not a
 * policy: nothing in this module ever evaluates a `/JavaScript` action or any
 * other PDF action dictionary — it reads content-stream *text* operators
 * only, so there is nothing for an embedded script to execute against.
 */

export class PdfParseError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'PdfParseError';
  }
}

/** Bounds how much of a pathologically large PDF this extractor will scan (malformed input → controlled failure). */
const MAX_OBJECTS_SCANNED = 20_000;

const STREAM_RE = /stream\r?\n([\s\S]*?)\r?\nendstream/g;

/** Decode PDF string escapes inside a `(...)` literal: `\(`, `\)`, `\\`, `\n`, octal `\ddd`. */
function decodePdfLiteralString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    if (/[0-7]/.test(next)) {
      const octal = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)![0];
      out += String.fromCharCode(parseInt(octal, 8) & 0xff);
      i += octal.length;
      continue;
    }
    const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
    out += map[next] ?? next;
    i += 1;
  }
  return out;
}

/** Extract text from `Tj` / `TJ` operators in one decoded content stream. */
function extractTextOperators(content: string): string {
  const parts: string[] = [];

  // (literal string) Tj
  for (const match of content.matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)) {
    parts.push(decodePdfLiteralString(match[1]!));
  }

  // [ (literal) -120 (literal) ... ] TJ — an array of strings and kerning numbers.
  for (const arrayMatch of content.matchAll(/\[((?:[^[\]\\]|\\.)*)\]\s*TJ/g)) {
    const inner = arrayMatch[1]!;
    for (const stringMatch of inner.matchAll(/\(((?:[^()\\]|\\.)*)\)/g)) {
      parts.push(decodePdfLiteralString(stringMatch[1]!));
    }
  }

  return parts.join(' ');
}

function tryInflate(raw: Buffer): Buffer | null {
  try {
    return inflateSync(raw);
  } catch {
    return null;
  }
}

/**
 * AC-1 — text extraction for the PDF kind.
 * AC-3 — a text-layer-free PDF is a specific, named failure
 * (`pdf_no_text_layer`, EX-P9-02a), never an empty silent success.
 */
export function parsePdf(bytes: Buffer): { text: string } {
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new PdfParseError('malformed_input', 'not a PDF (missing %PDF- header)');
  }

  const source = bytes.toString('latin1');
  const textParts: string[] = [];
  let scanned = 0;

  for (const match of source.matchAll(STREAM_RE)) {
    if (scanned >= MAX_OBJECTS_SCANNED) break;
    scanned += 1;

    const streamBody = Buffer.from(match[1]!, 'latin1');
    // Only FlateDecode is attempted (the overwhelmingly common case); a
    // stream that fails to inflate is skipped rather than aborting the whole
    // document — one bad object should not sink an otherwise-readable file.
    const inflated = tryInflate(streamBody);
    const decoded = (inflated ?? streamBody).toString('latin1');
    const text = extractTextOperators(decoded);
    if (text.trim().length > 0) textParts.push(text);
  }

  const combined = textParts.join('\n').trim();
  if (combined.length === 0) {
    throw new PdfParseError('pdf_no_text_layer', 'no extractable text layer was found in this PDF');
  }

  return { text: combined };
}

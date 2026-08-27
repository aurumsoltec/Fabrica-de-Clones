import type { KnowledgeFailureReason } from '@vyra/contracts';
import { listZipEntries, readZipEntry } from './zip-reader';

/**
 * OOXML text extraction (P9.02) — Word (`document`) and PowerPoint
 * (`presentation`) kinds, both zip containers of XML per ECMA-376.
 *
 * Text runs live in `<w:t>` (Word) or `<a:t>` (PowerPoint) elements; this
 * strips everything else rather than fully parsing the XML, which is
 * sufficient for chunking/embedding and keeps the parser bounded and simple
 * (no XML-parser dependency, so no XXE surface either).
 */

export class OoxmlParseError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'OoxmlParseError';
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Runs within one XML part are concatenated with no separator: OOXML splits
 * a single logical run of text across `<w:t>`/`<a:t>` elements at formatting
 * boundaries (bold, a spell-check region, ...), so a run can end or start
 * mid-word. Whitespace between words is preserved *inside* the run text
 * itself (`xml:space="preserve"`), which is why joining with `''` — not a
 * space — is the correct concatenation here.
 */
function extractRuns(xml: string, tag: 'w:t' | 'a:t'): string {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g');
  return [...xml.matchAll(pattern)].map((m) => decodeXmlEntities(m[1] ?? '')).join('');
}

/** `presentation` — every `ppt/slides/slideN.xml` entry, in slide order, one slide per element (space-joined). */
function extractPresentationText(bytes: Buffer): string {
  const entries = listZipEntries(bytes)
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))
    .sort((a, b) => {
      const numOf = (n: string) => Number(n.match(/slide(\d+)\.xml$/)![1]);
      return numOf(a.name) - numOf(b.name);
    });

  const slideTexts: string[] = [];
  for (const entry of entries) {
    const xml = readZipEntry(bytes, entry).toString('utf8');
    const text = extractRuns(xml, 'a:t');
    if (text.length > 0) slideTexts.push(text);
  }
  return slideTexts.join(' ');
}

/** `document` — `word/document.xml`. */
function extractDocumentText(bytes: Buffer): string {
  const entry = listZipEntries(bytes).find((e) => e.name === 'word/document.xml');
  if (!entry) return '';
  const xml = readZipEntry(bytes, entry).toString('utf8');
  return extractRuns(xml, 'w:t');
}

/** AC-1 — text extraction for the `document`/`presentation` kinds. AC-3 — a malformed archive is a named failure. */
export function parseOoxml(bytes: Buffer, kind: 'document' | 'presentation'): { text: string } {
  let text: string;
  try {
    text = kind === 'presentation' ? extractPresentationText(bytes) : extractDocumentText(bytes);
  } catch (error) {
    throw new OoxmlParseError(
      'malformed_input',
      `could not read the OOXML package: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }

  if (text.trim().length === 0) {
    throw new OoxmlParseError('malformed_input', `no ${kind === 'presentation' ? 'slide' : 'document'} text found`);
  }
  return { text: text.trim() };
}

import type { KnowledgeSourceKind } from '@vyra/contracts';
import { HtmlParseError, parseHtml } from './html';
import { OoxmlParseError, parseOoxml } from './ooxml';
import { parsePdf, PdfParseError } from './pdf';
import { parsePlainText, TextParseError } from './plaintext';

export { chunkText, type ChunkParams, type TextChunk } from './chunk';
export { HtmlParseError, OoxmlParseError, PdfParseError, TextParseError };

/**
 * Parser dispatch (P9.02 AC-1) — one parser per accepted kind in
 * `knowledge-engine.md` §2, selected by the content type the upload
 * validator already sniffed from the actual bytes (never the tenant's
 * declared type or a filename extension).
 */

export type ParseFailureError = PdfParseError | OoxmlParseError | TextParseError | HtmlParseError;

export interface ParsedContent {
  text: string;
}

/**
 * `sniffedContentType` comes from `validateUpload`, which already ran before
 * this is called (P9.07 gates P9.02). `kind` disambiguates `application/zip`
 * between Word and PowerPoint, since both share the same magic bytes.
 */
export function parseByKind(
  kind: KnowledgeSourceKind,
  sniffedContentType: string,
  bytes: Buffer,
): ParsedContent {
  if (sniffedContentType === 'application/pdf' || kind === 'pdf') {
    return parsePdf(bytes);
  }
  if (sniffedContentType === 'application/zip') {
    return parseOoxml(bytes, kind === 'presentation' ? 'presentation' : 'document');
  }
  if (sniffedContentType === 'text/html') {
    return parseHtml(bytes);
  }
  // audio is out of scope here — the pipeline routes it to transcription
  // failure before ever reaching a parser (P9.02 "Out of scope").
  return parsePlainText(bytes);
}

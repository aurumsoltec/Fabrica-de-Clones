import { deflateSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { parsePdf, PdfParseError } from './pdf';

/**
 * P9.02 verification gate — EX-P9-02a: "GIVEN a PDF whose text layer is
 * absent, WHEN parsing runs, THEN a specific failure reason is recorded
 * rather than an empty success."
 */

function buildPdf(contentStreamText: string): Buffer {
  const deflated = deflateSync(Buffer.from(contentStreamText, 'latin1'));
  const body = `stream\n${deflated.toString('latin1')}\nendstream`;
  return Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Length ${deflated.length} /Filter /FlateDecode >>\n${body}\nendobj\n%%EOF`, 'latin1');
}

describe('parsePdf — AC-1 text extraction', () => {
  it('extracts text from a Tj operator inside a FlateDecode stream', () => {
    const pdf = buildPdf('BT /F1 12 Tf (Hello knowledge engine) Tj ET');
    expect(parsePdf(pdf).text).toContain('Hello knowledge engine');
  });

  it('extracts text from a TJ array operator with kerning numbers interleaved', () => {
    const pdf = buildPdf('BT [(Hel)-20(lo) 10 (World)] TJ ET');
    const { text } = parsePdf(pdf);
    expect(text).toContain('Hel');
    expect(text).toContain('lo');
    expect(text).toContain('World');
  });

  it('decodes escaped parentheses and backslashes', () => {
    const pdf = buildPdf('BT (a \\(b\\) c \\\\ d) Tj ET');
    expect(parsePdf(pdf).text).toBe('a (b) c \\ d');
  });

  it('concatenates text across multiple content streams', () => {
    const one = buildPdf('BT (page one) Tj ET');
    const two = buildPdf('BT (page two) Tj ET');
    // Concatenate two minimal PDFs' stream bodies isn't a valid multi-page
    // PDF, but parsePdf scans stream...endstream anywhere in the byte
    // stream, which is exactly the property under test.
    const combined = Buffer.concat([one, Buffer.from('\n'), two]);
    const { text } = parsePdf(combined);
    expect(text).toContain('page one');
    expect(text).toContain('page two');
  });
});

describe('parsePdf — AC-3 EX-P9-02a: a text-layer-free PDF fails with a specific reason', () => {
  it('throws PdfParseError with reason pdf_no_text_layer when no Tj/TJ operator is found', () => {
    // A PDF with a stream that decodes but contains no text-showing operator
    // (e.g. an image-only page).
    const pdf = buildPdf('q 100 0 0 100 0 0 cm /Im0 Do Q');
    try {
      parsePdf(pdf);
      expect.unreachable('expected parsePdf to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(PdfParseError);
      expect((error as PdfParseError).reason).toBe('pdf_no_text_layer');
    }
  });

  it('rejects a non-PDF as malformed_input rather than pretending success', () => {
    try {
      parsePdf(Buffer.from('not a pdf'));
      expect.unreachable();
    } catch (error) {
      expect((error as PdfParseError).reason).toBe('malformed_input');
    }
  });
});

import { describe, it, expect } from 'vitest';
import {
  inspectZipArchive,
  readBounded,
  sniffContentType,
  UploadValidationError,
  validateUpload,
} from './upload-validation';

/**
 * P9.07 verification gate — class 13 malicious-upload tests. FF-26's own
 * list: "an extension-spoofed file, an oversized file, a macro-bearing
 * document and a decompression bomb; all rejected before parsing."
 */

const CONFIG = { maxUploadBytes: 1_000_000, archiveMaxRatio: 100, archiveMaxUncompressedBytes: 5_000_000 };

function pdfBytes(size = 32): Buffer {
  const body = Buffer.alloc(size, 0x20);
  Buffer.from('%PDF-1.7\n').copy(body);
  return body;
}

/**
 * A minimal, hand-built ZIP: a real local-header signature (so magic-byte
 * sniffing sees a genuine zip) followed by a central directory whose
 * declared sizes can be set independently of the bytes actually present —
 * `inspectZipArchive` never decompresses entry data, only reads the central
 * directory's declared fields, which is exactly the property under test.
 */
function buildZipBytes(entries: Array<{ name: string; compressedSize: number; uncompressedSize: number }>): Buffer {
  const localHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]); // just enough to sniff as zip

  const centralDirParts: Buffer[] = [];
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'ascii');
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt32LE(entry.compressedSize, 20);
    header.writeUInt32LE(entry.uncompressedSize, 24);
    header.writeUInt16LE(nameBuf.length, 28);
    centralDirParts.push(Buffer.concat([header, nameBuf]));
  }
  const centralDir = Buffer.concat(centralDirParts);
  const centralDirOffset = localHeader.length;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(centralDirOffset, 16);

  return Buffer.concat([localHeader, centralDir, eocd]);
}

describe('sniffContentType — content decides, not the extension/declaration (AC-1)', () => {
  it('recognises a PDF by magic bytes', () => {
    expect(sniffContentType(pdfBytes())).toBe('application/pdf');
  });

  it('recognises a zip-family archive', () => {
    expect(sniffContentType(buildZipBytes([{ name: 'a', compressedSize: 1, uncompressedSize: 1 }]))).toBe(
      'application/zip',
    );
  });

  it('recognises plain text', () => {
    expect(sniffContentType(Buffer.from('hello world, this is plain text', 'utf8'))).toBe('text/plain');
  });

  it('returns null for an unrecognisable binary blob (e.g. a renamed executable)', () => {
    const elfMagic = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, ...Array(24).fill(0)]);
    expect(sniffContentType(elfMagic)).toBeNull();
  });
});

describe('inspectZipArchive — bounded, no decompression (AC-3)', () => {
  it('sums declared sizes across entries without touching entry data', () => {
    const zip = buildZipBytes([
      { name: 'a.xml', compressedSize: 100, uncompressedSize: 500 },
      { name: 'b.xml', compressedSize: 200, uncompressedSize: 1000 },
    ]);
    const result = inspectZipArchive(zip);
    expect(result).toEqual({ entryCount: 2, totalCompressedBytes: 300, totalUncompressedBytes: 1500 });
  });

  it('returns null when there is no central directory (not a real zip)', () => {
    expect(inspectZipArchive(Buffer.from('not a zip at all'))).toBeNull();
  });
});

describe('validateUpload — the single gate before parsing (AC-1..AC-4)', () => {
  it('accepts a well-formed PDF declared correctly', () => {
    const result = validateUpload({
      declaredContentType: 'application/pdf',
      declaredByteSize: 32,
      bytes: pdfBytes(),
      config: CONFIG,
    });
    expect(result.sniffedContentType).toBe('application/pdf');
  });

  it('EX-P9-03 — rejects a declared type that does not match the actual bytes (extension-spoofed)', () => {
    expect(() =>
      validateUpload({
        declaredContentType: 'application/pdf',
        declaredByteSize: 32,
        bytes: Buffer.from('this is not a pdf, just text pretending to be one'),
        config: CONFIG,
      }),
    ).toThrow(UploadValidationError);

    try {
      validateUpload({
        declaredContentType: 'application/pdf',
        declaredByteSize: 32,
        bytes: Buffer.from('this is not a pdf, just text pretending to be one'),
        config: CONFIG,
      });
    } catch (error) {
      expect((error as UploadValidationError).reason).toBe('mime_mismatch');
    }
  });

  it('rejects an oversized upload before content is even sniffed', () => {
    const bytes = pdfBytes(10);
    try {
      validateUpload({
        declaredContentType: 'application/pdf',
        declaredByteSize: 2_000_000,
        bytes,
        config: CONFIG,
      });
      expect.unreachable();
    } catch (error) {
      expect((error as UploadValidationError).reason).toBe('oversized_upload');
    }
  });

  it('rejects a decompression bomb by declared uncompressed size', () => {
    const zip = buildZipBytes([{ name: 'bomb.xml', compressedSize: 100, uncompressedSize: 50_000_000 }]);
    try {
      validateUpload({
        declaredContentType: 'application/zip',
        declaredByteSize: zip.length,
        bytes: zip,
        config: CONFIG,
      });
      expect.unreachable();
    } catch (error) {
      expect((error as UploadValidationError).reason).toBe('decompression_bomb');
    }
  });

  it('rejects a decompression bomb by expansion ratio even under the absolute cap', () => {
    const zip = buildZipBytes([{ name: 'bomb.xml', compressedSize: 10, uncompressedSize: 10_000 }]);
    const tightConfig = { ...CONFIG, archiveMaxRatio: 10, archiveMaxUncompressedBytes: 5_000_000 };
    try {
      validateUpload({ declaredContentType: 'application/zip', declaredByteSize: zip.length, bytes: zip, config: tightConfig });
      expect.unreachable();
    } catch (error) {
      expect((error as UploadValidationError).reason).toBe('decompression_bomb');
    }
  });

  it('accepts a docx declaring the OOXML content type for zip-sniffed bytes', () => {
    const zip = buildZipBytes([{ name: 'word/document.xml', compressedSize: 10, uncompressedSize: 20 }]);
    const result = validateUpload({
      declaredContentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      declaredByteSize: zip.length,
      bytes: zip,
      config: CONFIG,
    });
    expect(result.sniffedContentType).toBe('application/zip');
  });
});

describe('readBounded — AC-2, aborted mid-stream rather than fully buffered', () => {
  async function* chunks(sizes: number[]) {
    for (const size of sizes) yield new Uint8Array(size);
  }

  it('collects a stream within the cap', async () => {
    const buffer = await readBounded(chunks([10, 10, 10]), 100);
    expect(buffer.length).toBe(30);
  });

  it('aborts as soon as the running total would exceed the cap', async () => {
    let yielded = 0;
    async function* tracked() {
      for (const size of [50, 50, 50]) {
        yielded += size;
        yield new Uint8Array(size);
      }
    }
    await expect(readBounded(tracked(), 80)).rejects.toThrow(UploadValidationError);
    // Only two chunks (100 bytes) were ever pulled before the cap tripped —
    // the third chunk's bytes were never requested from the source.
    expect(yielded).toBe(100);
  });
});

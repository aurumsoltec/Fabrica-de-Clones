import type { KnowledgeFailureReason } from '@vyra/contracts';

/**
 * Upload validation (P9.07) — `security-architecture.md` §7,
 * `knowledge-engine.md` §5, FF-26.
 *
 * "File uploads validated by content sniffing, not extension." Every check
 * here is pure (bytes in, verdict out) so it is testable without a real S3
 * object and reusable from both the `upload` and `link` ingestion paths
 * (`knowledge-engine.md` §5's oversize/malicious-content/decompression-bomb
 * mitigations apply to a fetched link exactly as they do to an uploaded file).
 */

export class UploadValidationError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'UploadValidationError';
  }
}

const SNIFFABLE = [
  { contentType: 'application/pdf', test: (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  {
    // OOXML (docx/pptx/xlsx) and plain zip share this magic number.
    contentType: 'application/zip',
    test: (b: Buffer) =>
      b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) && (b[3] === 0x04 || b[3] === 0x06),
  },
  {
    contentType: 'audio/mpeg',
    test: (b: Buffer) =>
      b.subarray(0, 3).toString('latin1') === 'ID3' || (b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0),
  },
  { contentType: 'audio/wav', test: (b: Buffer) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE' },
  { contentType: 'audio/ogg', test: (b: Buffer) => b.subarray(0, 4).toString('latin1') === 'OggS' },
  { contentType: 'audio/mp4', test: (b: Buffer) => b.subarray(4, 8).toString('latin1') === 'ftyp' },
];

/**
 * Content-type families that are equivalent for AC-1's purposes — a browser
 * or a client library may declare any of several conventional MIME strings
 * for the same actual format (e.g. an OOXML `.docx` declares Word's own
 * type, not bare `application/zip`).
 */
const EQUIVALENT_DECLARED_TYPES: Readonly<Record<string, readonly string[]>> = {
  'application/zip': [
    'application/zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  'audio/mpeg': ['audio/mpeg', 'audio/mp3'],
};

/** AC-1 — the actual bytes decide the type; the declared header/extension is only cross-checked against it. */
export function sniffContentType(bytes: Buffer): string | null {
  for (const candidate of SNIFFABLE) {
    if (candidate.test(bytes)) return candidate.contentType;
  }
  if (isLikelyPlainText(bytes)) return 'text/plain';
  return null;
}

/** A conservative "looks like UTF-8 text, not binary" heuristic for the plain-text kinds. */
function isLikelyPlainText(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, 4096);
  if (sample.length === 0) return true;
  let controlBytes = 0;
  for (const byte of sample) {
    if (byte === 0) return false; // a NUL byte never appears in real text
    const isPrintable = byte >= 0x20 && byte < 0x7f;
    const isCommonWhitespace = byte === 0x09 || byte === 0x0a || byte === 0x0d;
    const isUtf8Continuation = byte >= 0x80;
    if (!isPrintable && !isCommonWhitespace && !isUtf8Continuation) controlBytes += 1;
  }
  return controlBytes / sample.length < 0.01;
}

export interface ArchiveInspection {
  entryCount: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const MAX_COMMENT_LENGTH = 65_535;
const MAX_ENTRIES_SCANNED = 100_000;

/**
 * AC-3 — inspect a ZIP-family archive's *central directory* to learn its
 * declared compressed/uncompressed sizes without decompressing a single
 * byte of content. This is what makes bounding a decompression bomb cheap:
 * the check runs in time proportional to the entry count, not the (attacker
 * controlled, potentially enormous) uncompressed size.
 */
export function inspectZipArchive(bytes: Buffer): ArchiveInspection | null {
  const searchStart = Math.max(0, bytes.length - MAX_COMMENT_LENGTH - 22);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= searchStart; i -= 1) {
    if (bytes.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = bytes.readUInt16LE(eocdOffset + 10);
  let centralDirOffset = bytes.readUInt32LE(eocdOffset + 16);

  let entryCount = 0;
  let totalCompressedBytes = 0;
  let totalUncompressedBytes = 0;

  for (let i = 0; i < totalEntries && i < MAX_ENTRIES_SCANNED; i += 1) {
    if (centralDirOffset + 46 > bytes.length) break;
    if (bytes.readUInt32LE(centralDirOffset) !== CENTRAL_DIR_SIGNATURE) break;

    const compressedSize = bytes.readUInt32LE(centralDirOffset + 20);
    const uncompressedSize = bytes.readUInt32LE(centralDirOffset + 24);
    const nameLength = bytes.readUInt16LE(centralDirOffset + 28);
    const extraLength = bytes.readUInt16LE(centralDirOffset + 30);
    const commentLength = bytes.readUInt16LE(centralDirOffset + 32);

    totalCompressedBytes += compressedSize;
    totalUncompressedBytes += uncompressedSize;
    entryCount += 1;

    centralDirOffset += 46 + nameLength + extraLength + commentLength;
  }

  return { entryCount, totalCompressedBytes, totalUncompressedBytes };
}

export interface UploadValidationConfig {
  maxUploadBytes: number;
  archiveMaxRatio: number;
  archiveMaxUncompressedBytes: number;
}

export interface ValidateUploadInput {
  declaredContentType: string;
  declaredByteSize: number;
  bytes: Buffer;
  config: UploadValidationConfig;
}

/**
 * The single validation gate every upload/link byte stream passes through
 * before a parser ever sees it (AC-1..AC-4). Throws `UploadValidationError`
 * with a stable reason on the first failing check; never returns a partial
 * "mostly valid" verdict.
 */
export function validateUpload(input: ValidateUploadInput): { sniffedContentType: string } {
  // AC-2 — size is checked before content is interpreted at all.
  if (input.declaredByteSize > input.config.maxUploadBytes || input.bytes.length > input.config.maxUploadBytes) {
    throw new UploadValidationError(
      'oversized_upload',
      `upload exceeds the configured limit of ${input.config.maxUploadBytes} bytes`,
    );
  }

  // AC-1 — the actual bytes decide, never the declared header alone.
  const sniffed = sniffContentType(input.bytes);
  if (!sniffed) {
    throw new UploadValidationError(
      'mime_mismatch',
      'the upload\'s actual content does not match any accepted format',
    );
  }
  const acceptedDeclarations = EQUIVALENT_DECLARED_TYPES[sniffed] ?? [sniffed];
  if (!acceptedDeclarations.includes(input.declaredContentType)) {
    throw new UploadValidationError(
      'mime_mismatch',
      `declared content type "${input.declaredContentType}" does not match the sniffed type "${sniffed}"`,
    );
  }

  // AC-3 — archive/decompression bounds, only relevant to zip-family content.
  if (sniffed === 'application/zip') {
    const archive = inspectZipArchive(input.bytes);
    if (!archive) {
      throw new UploadValidationError('malformed_input', 'zip-family archive has no readable central directory');
    }
    if (archive.totalUncompressedBytes > input.config.archiveMaxUncompressedBytes) {
      throw new UploadValidationError(
        'decompression_bomb',
        `archive declares ${archive.totalUncompressedBytes} uncompressed bytes, above the configured cap`,
      );
    }
    const ratio =
      archive.totalCompressedBytes === 0
        ? archive.totalUncompressedBytes > 0
          ? Number.POSITIVE_INFINITY
          : 0
        : archive.totalUncompressedBytes / archive.totalCompressedBytes;
    if (ratio > input.config.archiveMaxRatio) {
      throw new UploadValidationError(
        'decompression_bomb',
        `archive expansion ratio ${ratio.toFixed(1)}x exceeds the configured maximum of ${input.config.archiveMaxRatio}x`,
      );
    }
  }

  return { sniffedContentType: sniffed };
}

/**
 * A streaming byte collector bounded to `maxBytes` (AC-2 "enforced ... before
 * the file is fully processed"): the source is aborted the moment the running
 * total would exceed the cap, so an oversized object is never fully buffered
 * — the check is not "read it all, then measure it".
 */
export async function readBounded(
  source: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of source) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new UploadValidationError('oversized_upload', `stream exceeded ${maxBytes} bytes while reading`);
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

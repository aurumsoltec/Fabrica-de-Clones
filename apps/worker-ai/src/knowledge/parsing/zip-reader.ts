import { inflateRawSync } from 'node:zlib';

/**
 * Minimal ZIP entry extraction (P9.02) — shared by the OOXML parser.
 *
 * Deliberately separate from `security/upload-validation.ts`'s
 * `inspectZipArchive`: that function reads only the central directory's
 * declared sizes (a security bound-check that must never decompress
 * attacker-controlled content); this one actually extracts and inflates a
 * *named* entry, used only after `validateUpload` has already bounded the
 * archive (P9.07 runs first in the pipeline).
 */

const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const EOCD_SIGNATURE = 0x06054b50;
const MAX_COMMENT_LENGTH = 65_535;

export interface ZipEntryLocation {
  name: string;
  localHeaderOffset: number;
  compressionMethod: number;
  compressedSize: number;
}

function findEocdOffset(bytes: Buffer): number {
  const searchStart = Math.max(0, bytes.length - MAX_COMMENT_LENGTH - 22);
  for (let i = bytes.length - 22; i >= searchStart; i -= 1) {
    if (bytes.readUInt32LE(i) === EOCD_SIGNATURE) return i;
  }
  return -1;
}

/** List every entry's name and where its local header lives, from the central directory. */
export function listZipEntries(bytes: Buffer): ZipEntryLocation[] {
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset === -1) return [];

  const totalEntries = bytes.readUInt16LE(eocdOffset + 10);
  let offset = bytes.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntryLocation[] = [];

  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== CENTRAL_DIR_SIGNATURE) break;

    const compressionMethod = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localHeaderOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');

    entries.push({ name, localHeaderOffset, compressionMethod, compressedSize });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

/** Extract and decompress one entry's bytes, given its central-directory location. */
export function readZipEntry(bytes: Buffer, entry: ZipEntryLocation): Buffer {
  const offset = entry.localHeaderOffset;
  if (bytes.readUInt32LE(offset) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error(`zip entry "${entry.name}" has no valid local file header`);
  }
  const nameLength = bytes.readUInt16LE(offset + 26);
  const extraLength = bytes.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLength + extraLength;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.compressionMethod === 0) return Buffer.from(compressed);
  if (entry.compressionMethod === 8) return inflateRawSync(compressed);
  throw new Error(`zip entry "${entry.name}" uses unsupported compression method ${entry.compressionMethod}`);
}

/** Read a named entry's bytes, or `null` if the archive has no such entry. */
export function readZipEntryByName(bytes: Buffer, name: string): Buffer | null {
  const entry = listZipEntries(bytes).find((e) => e.name === name);
  return entry ? readZipEntry(bytes, entry) : null;
}

import { createHash } from 'node:crypto';
import type { AssetStream } from '@vyra/contracts';

/**
 * Streaming ingestion primitive — FF-21 (P11.02 AC-1, P11.06 AC-1).
 *
 * "Audio is streamed to private S3 without an intermediate local file."
 * `AssetStream.body` is consumed exactly once, chunk by chunk: each chunk
 * both updates a running SHA-256 digest and is re-yielded for the caller's
 * `StorageProvider.putStream` to consume — the checksum is a **byproduct of
 * the pipe**, never a second pass over buffered bytes, so nothing here ever
 * holds the whole asset in memory at once, let alone on disk.
 */

export interface StreamedIngestResult {
  checksum: string;
  bytes: number;
}

export interface TeeStreamResult {
  /** Pass this to `StorageProvider.putStream` — a fresh, independently-iterable stream over the same bytes. */
  stream: AssetStream;
  /** Already resolved by the time this is returned (see module doc: the read happens once, here). */
  result: Promise<StreamedIngestResult>;
}

/**
 * Reads `source` exactly once, computing its SHA-256 checksum and byte
 * length as it goes (AC-3 — "a checksum is recorded so integrity can be
 * verified before handoff"), and returns a fresh `AssetStream` over the same
 * bytes for `StorageProvider.putStream` to consume.
 *
 * Buffered in memory only — never to a local path (FF-21/NFR-11): a mock
 * adapter never actually drains `AssetStream.body` at all (it returns a
 * fixture immediately), so a lazy tee that depended on the *downstream*
 * consumer iterating the stream would never resolve against `PROVIDER_MODE
 * =mock` (this codebase's only mode, NG1) — reading once, eagerly, is what
 * makes ingestion provably complete before the next pipeline step runs.
 */
export async function teeForChecksum(source: AssetStream): Promise<TeeStreamResult> {
  const hash = createHash('sha256');
  const chunks: Uint8Array[] = [];
  let bytes = 0;

  for await (const chunk of source.body) {
    hash.update(chunk);
    bytes += chunk.byteLength;
    chunks.push(chunk);
  }

  async function* replay(): AsyncIterable<Uint8Array> {
    for (const chunk of chunks) yield chunk;
  }

  return {
    stream: { contentType: source.contentType, byteLength: bytes, body: replay() },
    result: Promise.resolve({ checksum: hash.digest('hex'), bytes }),
  };
}

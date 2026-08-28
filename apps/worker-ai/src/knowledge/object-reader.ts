import * as http from 'node:http';
import * as https from 'node:https';
import type { ProviderRef } from '@vyra/contracts';
import type { StorageProvider } from '@vyra/providers';

/**
 * Reads an uploaded source's bytes for ingestion (P9.01/P9.02).
 *
 * `origin = 'upload'` objects live in **our own** private S3 (ADR-0016); the
 * signed-read URL this issues points at CloudFront, not at anything a tenant
 * supplied. That is the reason this fetch does **not** go through the P9.06
 * egress guard: the guard defends against a *tenant-chosen* destination
 * (the `link` origin), and applying it here would refuse our own asset
 * delivery infrastructure. `origin = 'link'` bytes come from
 * `security/egress-guard.ts` instead — see `pipeline.ts`.
 */

export interface ObjectReader {
  (sourceUri: string): Promise<Buffer>;
}

/** `sourceUri` for an `upload` origin encodes the storage ref: `s3://<vendor-external-id>`. */
function toProviderRef(sourceUri: string): ProviderRef {
  const externalId = sourceUri.replace(/^s3:\/\//, '');
  return { vendor: 's3', externalId };
}

/** P9.07 AC-2 — aborted mid-stream once the running total would exceed the cap, never fully buffered first. */
function fetchUrl(url: string, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    client
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            res.destroy(new Error(`object exceeded ${maxBytes} bytes while reading`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

export interface CreateObjectReaderOptions {
  storage: StorageProvider;
  signedReadTtlSeconds: number;
  maxBytes: number;
}

export function createObjectReader(options: CreateObjectReaderOptions): ObjectReader {
  return async (sourceUri) => {
    const signed = await options.storage.createSignedRead({
      asset: toProviderRef(sourceUri),
      ttlSeconds: options.signedReadTtlSeconds,
    });
    return fetchUrl(signed.url, options.maxBytes);
  };
}

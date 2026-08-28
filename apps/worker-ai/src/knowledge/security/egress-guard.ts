import { promises as dns } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import type { KnowledgeFailureReason } from '@vyra/contracts';
import { classifyAddress } from './ip-ranges';

/**
 * SSRF egress guard (P9.06) — `security-architecture.md` §8,
 * `knowledge-engine.md` §5, FF-25.
 *
 * "Outbound HTTP from workers goes through an allowlist... fetch only via an
 * egress allowlist proxy; deny RFC1918, link-local, metadata endpoints,
 * and non-http(s) schemes; no redirect following to a denied target; DNS
 * re-resolution pinned."
 *
 * The defence is structural, not a courtesy check followed by a normal
 * fetch: `resolveForEgress` is the ONLY place a hostname is resolved, and the
 * connection this module opens is pinned to the address that resolution
 * validated (`servername`/`Host` still carry the original hostname, for TLS
 * SNI and virtual hosting) — a DNS answer that changes between the check and
 * the connect can never matter, because there is no second lookup to answer
 * it (AC-2 "pinned").
 */

export class EgressDeniedError extends Error {
  constructor(
    public readonly reason: KnowledgeFailureReason,
    message: string,
  ) {
    super(message);
    this.name = 'EgressDeniedError';
  }
}

export interface EgressGuardConfig {
  allowedSchemes: ReadonlySet<string>;
  allowedPorts: ReadonlySet<number>;
  maxRedirects: number;
  fetchTimeoutMs: number;
  maxResponseBytes: number;
}

/** Parse the comma-separated config strings into the guard's config shape (FF-13). */
export function buildEgressGuardConfig(input: {
  allowedSchemes: string;
  allowedPorts: string;
  maxRedirects: number;
  fetchTimeoutMs: number;
  maxResponseBytes: number;
}): EgressGuardConfig {
  return {
    allowedSchemes: new Set(
      input.allowedSchemes.split(',').map((s) => `${s.trim().toLowerCase()}:`),
    ),
    allowedPorts: new Set(input.allowedPorts.split(',').map((p) => Number(p.trim()))),
    maxRedirects: input.maxRedirects,
    fetchTimeoutMs: input.fetchTimeoutMs,
    maxResponseBytes: input.maxResponseBytes,
  };
}

export interface DnsLookupFn {
  (hostname: string): Promise<Array<{ address: string; family: 4 | 6 }>>;
}

export const defaultDnsLookup: DnsLookupFn = async (hostname) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family as 4 | 6 }));
};

export interface ResolvedEgressTarget {
  url: URL;
  /** The address every subsequent step connects to — never re-resolved. */
  pinnedAddress: string;
  family: 4 | 6;
  port: number;
}

/**
 * Validate a URL against the allowlist and resolve it to a single, checked
 * address (AC-1, AC-3). Every resolved address for the hostname is checked
 * (not only the first) — a hostname that resolves to several addresses is
 * refused if *any* of them lands in a denied range, since an attacker
 * controlling DNS could otherwise put a public address first.
 */
export async function resolveForEgress(
  rawUrl: string,
  config: EgressGuardConfig,
  lookup: DnsLookupFn = defaultDnsLookup,
): Promise<ResolvedEgressTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new EgressDeniedError('egress_denied_scheme', `"${rawUrl}" is not a valid URL`);
  }

  if (!config.allowedSchemes.has(url.protocol)) {
    throw new EgressDeniedError(
      'egress_denied_scheme',
      `scheme "${url.protocol}" is not on the egress allowlist`,
    );
  }

  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (!config.allowedPorts.has(port)) {
    throw new EgressDeniedError('egress_denied_scheme', `port ${port} is not on the egress allowlist`);
  }

  let addresses: Array<{ address: string; family: 4 | 6 }>;
  try {
    addresses = await lookup(url.hostname);
  } catch (error) {
    throw new EgressDeniedError(
      'egress_denied_network',
      `could not resolve "${url.hostname}": ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
  if (addresses.length === 0) {
    throw new EgressDeniedError('egress_denied_network', `"${url.hostname}" resolved to no address`);
  }

  for (const candidate of addresses) {
    const check = classifyAddress(candidate.address, candidate.family);
    if (check.denied) {
      throw new EgressDeniedError(
        'egress_denied_network',
        `"${url.hostname}" resolves to ${candidate.address}, which is denied (${check.reason})`,
      );
    }
  }

  const chosen = addresses[0]!;
  return { url, pinnedAddress: chosen.address, family: chosen.family, port };
}

export interface EgressResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  finalUrl: string;
}

/**
 * The network transport. Defaults to a real, pinned Node HTTP(S) request;
 * injectable so the redirect/timeout/size-cap orchestration below is fully
 * unit-testable without opening a real socket.
 */
export interface EgressTransport {
  (target: ResolvedEgressTarget, config: EgressGuardConfig): Promise<{
    statusCode: number;
    headers: Record<string, string | string[] | undefined>;
    location?: string;
    body: Buffer;
  }>;
}

export const nodeEgressTransport: EgressTransport = (target, config) =>
  new Promise((resolve, reject) => {
    const client = target.url.protocol === 'https:' ? https : http;
    const req = client.request({
      // Pinned: the connection target is the already-validated address, not
      // the hostname — there is no second DNS lookup for a rebinding attack
      // to exploit (AC-2).
      hostname: target.pinnedAddress,
      port: target.port,
      path: `${target.url.pathname}${target.url.search}`,
      method: 'GET',
      // TLS SNI / virtual hosting still use the original hostname.
      ...(target.url.protocol === 'https:' ? { servername: target.url.hostname } : {}),
      headers: { Host: target.url.hostname },
      timeout: config.fetchTimeoutMs,
    });

    req.on('timeout', () => req.destroy(new EgressDeniedError('egress_fetch_timeout', 'fetch timed out')));

    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > config.maxResponseBytes) {
          req.destroy(
            new EgressDeniedError('egress_response_too_large', 'response exceeded the configured byte cap'),
          );
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          location: res.headers.location,
          body: Buffer.concat(chunks),
        });
      });
      res.on('error', reject);
    });

    req.on('error', (error) => reject(error));
    req.end();
  });

export interface GuardedFetchOptions {
  config: EgressGuardConfig;
  lookup?: DnsLookupFn;
  transport?: EgressTransport;
}

/**
 * AC-2 — a redirect is re-validated at each hop, exactly as the first
 * request was, up to the configured hop budget. Nothing here trusts a
 * redirect target merely because the *first* host was allowed.
 */
export async function guardedFetch(rawUrl: string, options: GuardedFetchOptions): Promise<EgressResponse> {
  const lookup = options.lookup ?? defaultDnsLookup;
  const transport = options.transport ?? nodeEgressTransport;

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= options.config.maxRedirects; hop += 1) {
    const target = await resolveForEgress(currentUrl, options.config, lookup);
    const response = await transport(target, options.config);

    if (response.statusCode >= 300 && response.statusCode < 400 && response.location) {
      if (hop === options.config.maxRedirects) {
        throw new EgressDeniedError(
          'egress_denied_redirect',
          `redirect chain exceeded ${options.config.maxRedirects} hops`,
        );
      }
      // Resolve relative to the current URL; re-validated on the next loop
      // iteration, never followed on the strength of this hop's check.
      currentUrl = new URL(response.location, target.url).toString();
      continue;
    }

    return {
      statusCode: response.statusCode,
      headers: response.headers,
      body: response.body,
      finalUrl: target.url.toString(),
    };
  }

  // Unreachable: the loop always returns or throws.
  throw new EgressDeniedError('egress_denied_redirect', 'redirect resolution did not terminate');
}

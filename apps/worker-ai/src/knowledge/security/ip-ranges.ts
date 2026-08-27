/**
 * IP range classification for the egress guard (P9.06).
 *
 * `security-architecture.md` §8 / `knowledge-engine.md` §5: "deny RFC1918,
 * link-local, metadata endpoints (169.254.169.254)". This module is pure
 * (no I/O, no `dns`) so it is unit-testable against a fixed vector table
 * rather than depending on real DNS resolution.
 *
 * No third-party CIDR library: the fixed, small set of denied ranges below is
 * easier to review and to keep in sync with the architecture doc as plain
 * data than to pull in a dependency for.
 */

export interface Ipv4Range {
  family: 4;
  base: number;
  prefix: number;
}
export interface Ipv6Range {
  family: 6;
  base: bigint;
  prefix: number;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

/**
 * Parse an IPv6 address (including `::` compression and a trailing embedded
 * IPv4 tail like `::ffff:192.168.1.1`) into a 128-bit unsigned BigInt, or
 * `null` if the string is not a valid IPv6 address.
 */
export function ipv6ToBigInt(ip: string): bigint | null {
  let address = ip;

  // An embedded IPv4 tail: convert to two hextets and continue as pure IPv6.
  const lastColon = address.lastIndexOf(':');
  const tail = address.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = ipv4ToInt(tail);
    if (v4 === null) return null;
    const high = (v4 >>> 16) & 0xffff;
    const low = v4 & 0xffff;
    address = `${address.slice(0, lastColon + 1)}${high.toString(16)}:${low.toString(16)}`;
  }

  if (address.includes(':::')) return null;
  const doubleColonCount = (address.match(/::/g) ?? []).length;
  if (doubleColonCount > 1) return null;

  let head: string[];
  let tailGroups: string[];
  if (address.includes('::')) {
    const [headPart, tailPart] = address.split('::');
    head = headPart ? headPart.split(':') : [];
    tailGroups = tailPart ? tailPart.split(':') : [];
  } else {
    head = address.split(':');
    tailGroups = [];
  }

  const missing = 8 - (head.length + tailGroups.length);
  if (!address.includes('::') && missing !== 0) return null;
  if (address.includes('::') && missing < 0) return null;

  const groups = [...head, ...Array(Math.max(0, missing)).fill('0'), ...tailGroups];
  if (groups.length !== 8) return null;

  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

function cidr4(cidr: string): Ipv4Range {
  const [addr, prefixStr] = cidr.split('/');
  const base = ipv4ToInt(addr!);
  if (base === null) throw new Error(`invalid IPv4 CIDR: ${cidr}`);
  return { family: 4, base, prefix: Number(prefixStr) };
}

function cidr6(cidr: string): Ipv6Range {
  const [addr, prefixStr] = cidr.split('/');
  const base = ipv6ToBigInt(addr!);
  if (base === null) throw new Error(`invalid IPv6 CIDR: ${cidr}`);
  return { family: 6, base, prefix: Number(prefixStr) };
}

function ipv4InRange(address: number, range: Ipv4Range): boolean {
  if (range.prefix === 0) return true;
  const mask = range.prefix === 32 ? 0xffffffff : (0xffffffff << (32 - range.prefix)) >>> 0;
  return (address & mask) >>> 0 === (range.base & mask) >>> 0;
}

function ipv6InRange(address: bigint, range: Ipv6Range): boolean {
  if (range.prefix === 0) return true;
  const shift = BigInt(128 - range.prefix);
  return address >> shift === range.base >> shift;
}

/**
 * `knowledge-engine.md` §5's denied ranges plus the standard reserved blocks
 * a defensible SSRF guard also refuses: RFC1918 private space, loopback,
 * link-local (the metadata endpoint 169.254.169.254 lives inside it),
 * CGNAT, multicast, "this network", and broadcast.
 */
export const DENIED_IPV4_RANGES: readonly Ipv4Range[] = [
  cidr4('0.0.0.0/8'), // "this network"
  cidr4('10.0.0.0/8'), // RFC1918
  cidr4('100.64.0.0/10'), // CGNAT
  cidr4('127.0.0.0/8'), // loopback
  cidr4('169.254.0.0/16'), // link-local, incl. 169.254.169.254 (cloud metadata)
  cidr4('172.16.0.0/12'), // RFC1918
  cidr4('192.0.0.0/24'), // IETF protocol assignments
  cidr4('192.168.0.0/16'), // RFC1918
  cidr4('198.18.0.0/15'), // benchmarking
  cidr4('224.0.0.0/4'), // multicast
  cidr4('240.0.0.0/4'), // reserved
  cidr4('255.255.255.255/32'), // broadcast
];

export const DENIED_IPV6_RANGES: readonly Ipv6Range[] = [
  cidr6('::/128'), // unspecified
  cidr6('::1/128'), // loopback
  cidr6('fc00::/7'), // unique local (RFC1918 equivalent)
  cidr6('fe80::/10'), // link-local
  cidr6('ff00::/8'), // multicast
];

/**
 * Ranges that *embed* an IPv4 address rather than being dangerous in their
 * own right — the verdict for these delegates entirely to the embedded
 * address (AC-1): `::ffff:8.8.8.8` is public, `::ffff:169.254.169.254` is the
 * cloud metadata endpoint wearing a v4-mapped disguise.
 */
export const IPV4_EMBEDDING_IPV6_RANGES: readonly Ipv6Range[] = [
  cidr6('::ffff:0:0/96'), // IPv4-mapped
  cidr6('64:ff9b::/96'), // NAT64 well-known prefix
];

export interface AddressCheck {
  denied: boolean;
  reason?: string;
}

/**
 * AC-1 — classify one resolved address. An IPv4-mapped or NAT64-embedded
 * IPv6 address is unwrapped so its *embedded* IPv4 address is checked too:
 * `::ffff:169.254.169.254` must be refused exactly like the bare v4 form.
 */
export function classifyAddress(address: string, family: 4 | 6): AddressCheck {
  if (family === 4) {
    const value = ipv4ToInt(address);
    if (value === null) return { denied: true, reason: 'unparseable IPv4 address' };
    const hit = DENIED_IPV4_RANGES.find((r) => ipv4InRange(value, r));
    return hit ? { denied: true, reason: `in denied range (IPv4)` } : { denied: false };
  }

  const value = ipv6ToBigInt(address);
  if (value === null) return { denied: true, reason: 'unparseable IPv6 address' };

  // An address that merely *wears* an IPv4 address (mapped or NAT64) is
  // exactly as dangerous as that embedded address, no more and no less — the
  // wrapper itself is not the threat.
  if (IPV4_EMBEDDING_IPV6_RANGES.some((r) => ipv6InRange(value, r))) {
    const embeddedV4 = value & 0xffffffffn;
    const embeddedString = [24n, 16n, 8n, 0n].map((s) => (embeddedV4 >> s) & 0xffn).join('.');
    return classifyAddress(embeddedString, 4);
  }

  const hit = DENIED_IPV6_RANGES.find((r) => ipv6InRange(value, r));
  return hit ? { denied: true, reason: 'in denied range (IPv6)' } : { denied: false };
}

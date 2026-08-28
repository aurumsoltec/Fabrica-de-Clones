import { describe, it, expect } from 'vitest';
import { classifyAddress, ipv6ToBigInt } from './ip-ranges';

describe('ipv6ToBigInt — parsing correctness (foundation for the guard)', () => {
  it('parses the unspecified address', () => {
    expect(ipv6ToBigInt('::')).toBe(0n);
  });

  it('parses loopback', () => {
    expect(ipv6ToBigInt('::1')).toBe(1n);
  });

  it('parses a fully-expanded address', () => {
    expect(ipv6ToBigInt('2001:0db8:0000:0000:0000:0000:0000:0001')).toBe(
      ipv6ToBigInt('2001:db8::1'),
    );
  });

  it('parses an IPv4-mapped address', () => {
    const mapped = ipv6ToBigInt('::ffff:192.168.1.1');
    const expanded = ipv6ToBigInt('::ffff:c0a8:101');
    expect(mapped).toBe(expanded);
  });

  it('rejects a malformed address', () => {
    expect(ipv6ToBigInt('not-an-address')).toBeNull();
    expect(ipv6ToBigInt('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(ipv6ToBigInt(':::1')).toBeNull();
  });
});

describe('classifyAddress — IPv4 denials (AC-1, knowledge-engine.md §5)', () => {
  it.each([
    ['127.0.0.1', 'loopback'],
    ['127.0.0.53', 'loopback range'],
    ['10.0.0.1', 'RFC1918 10/8'],
    ['172.16.0.5', 'RFC1918 172.16/12'],
    ['192.168.1.1', 'RFC1918 192.168/16'],
    ['169.254.169.254', 'cloud metadata endpoint'],
    ['169.254.0.1', 'link-local'],
    ['0.0.0.0', 'this network'],
    ['100.64.0.1', 'CGNAT'],
    ['224.0.0.1', 'multicast'],
    ['255.255.255.255', 'broadcast'],
  ])('denies %s (%s)', (address) => {
    expect(classifyAddress(address, 4).denied).toBe(true);
  });

  it.each([
    ['8.8.8.8', "Google DNS"],
    ['1.1.1.1', 'Cloudflare DNS'],
    ['93.184.216.34', 'example.com (public)'],
  ])('allows %s (%s)', (address) => {
    expect(classifyAddress(address, 4).denied).toBe(false);
  });
});

describe('classifyAddress — IPv6 denials', () => {
  it.each([
    ['::1', 'loopback'],
    ['fe80::1', 'link-local'],
    ['fc00::1', 'unique local'],
    ['fd12:3456:789a::1', 'unique local (fd)'],
    ['ff02::1', 'multicast'],
    ['::', 'unspecified'],
  ])('denies %s (%s)', (address) => {
    expect(classifyAddress(address, 6).denied).toBe(true);
  });

  it('allows a public IPv6 address', () => {
    expect(classifyAddress('2001:4860:4860::8888', 6).denied).toBe(false); // Google DNS
  });

  it('unwraps an IPv4-mapped address and checks the embedded address (AC-1)', () => {
    expect(classifyAddress('::ffff:169.254.169.254', 6).denied).toBe(true);
    expect(classifyAddress('::ffff:127.0.0.1', 6).denied).toBe(true);
    expect(classifyAddress('::ffff:8.8.8.8', 6).denied).toBe(false);
  });

  it('unwraps a NAT64-embedded address', () => {
    expect(classifyAddress('64:ff9b::a9fe:a9fe', 6).denied).toBe(true); // 169.254.169.254
  });
});

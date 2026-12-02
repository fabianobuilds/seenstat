// Which IP addresses may be fetched: only addresses on the public internet. Shared by the core (reading a homepage) and the
// web app (checking a domain before a free check), so both use the same complete list.
import { BlockList, isIP } from "node:net";

// Two lists: Node's BlockList also matches IPv4 addresses against IPv4-mapped IPv6 rules (::ffff:0:0/96 would block all of IPv4).
const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  blockedV6.addSubnet(network, prefix, "ipv6");
}

/** True only for addresses on the public internet. Anything that is not a valid IP address is not public. */
export function isPublicAddress(address: string): boolean {
  const plain = address.trim().replace(/^\[|\]$/g, "");
  const family = isIP(plain);
  if (family === 4) return !blockedV4.check(plain, "ipv4");
  if (family === 6) {
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) forms are never fetched
    if (/^::(?:ffff:)?\d+\.\d+\.\d+\.\d+$/i.test(plain)) return false;
    return !blockedV6.check(plain, "ipv6");
  }
  return false;
}

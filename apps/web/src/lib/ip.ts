// The client IP is only ever stored as a salted hash (for the limits per visitor).
// Which header can be trusted depends on the host:
//   Vercel (VERCEL=1): x-vercel-forwarded-for, set by Vercel itself; x-forwarded-for as fallback (Vercel overwrites it).
//   Own server behind a reverse proxy: TRUST_PROXY=<number of proxies in front>, read from the right of x-forwarded-for.
//   Anything else: the headers come from the visitor and prove nothing, so every visitor counts as "unknown".
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { Env } from "./env";

/** A real IPv4 or IPv6 address, or null. */
function address(value: string | null | undefined): string | null {
  const candidate = value?.trim() ?? "";
  return candidate && candidate.length <= 64 && isIP(candidate) ? candidate : null;
}

/** TRUST_PROXY: "1", "true" or "yes" is one proxy, a number from 1 to 10 that many; anything else none. */
export function trustedProxies(env: Env = process.env): number {
  const raw = env.TRUST_PROXY?.trim().toLowerCase() ?? "";
  if (raw === "true" || raw === "yes") return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 0;
}

export function clientIp(headers: Headers, env: Env = process.env): string {
  if (env.VERCEL === "1") {
    return (
      address(headers.get("x-vercel-forwarded-for")?.split(",")[0]) ??
      address(headers.get("x-forwarded-for")?.split(",")[0]) ??
      "unknown"
    );
  }
  const hops = trustedProxies(env);
  if (hops === 0) return "unknown";
  // Each proxy appends the address it saw: the client is the entry the outermost trusted proxy added.
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const seen = chain.length >= hops ? address(chain[chain.length - hops]) : null;
  return seen ?? address(headers.get("x-real-ip")) ?? "unknown";
}

/** The eight groups of an IPv6 address as numbers, or null. Handles "::" and an IPv4 tail. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0] ?? "";
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4[1]!.split(".").map(Number) as [number, number, number, number];
    text = `${text.slice(0, -v4[1]!.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * What the limits count: an IPv4 address as it is, an IPv6 address as its /64 network (one connection usually gets a whole
 * /64, so counting single IPv6 addresses would allow endless checks), an IPv4 address written as IPv6 as the IPv4 address.
 */
export function limitKey(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const groups = ipv6Groups(ip);
  if (!groups) return ip;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff].join(".");
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}

export function hashIp(ip: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${limitKey(ip)}`).digest("hex");
}

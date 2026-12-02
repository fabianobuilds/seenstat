import { describe, expect, it } from "vitest";
import { clientIp, hashIp, limitKey, trustedProxies } from "@/lib/ip";

const h = (values: Record<string, string>) => new Headers(values);

describe("clientIp", () => {
  it("on Vercel prefers x-vercel-forwarded-for, set by Vercel itself", () => {
    const env = { VERCEL: "1" };
    expect(clientIp(h({ "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }), env)).toBe("203.0.113.7");
    expect(clientIp(h({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }), env)).toBe("198.51.100.1");
    expect(clientIp(h({}), env)).toBe("unknown");
  });

  it("checks every value as an IP address, anything else is unknown", () => {
    const env = { VERCEL: "1" };
    for (const bad of ["not-an-ip", "<script>", "203.0.113.7:443", "1.2.3", "x".repeat(100)]) {
      expect(clientIp(h({ "x-vercel-forwarded-for": bad }), env), bad).toBe("unknown");
    }
    expect(clientIp(h({ "x-vercel-forwarded-for": "2001:db8::1" }), env)).toBe("2001:db8::1");
  });

  it("on an own server trusts x-forwarded-for only with TRUST_PROXY, read from the right", () => {
    const headers = h({ "x-forwarded-for": "6.6.6.6, 203.0.113.7", "x-real-ip": "203.0.113.8" });
    // Without TRUST_PROXY the headers come from the visitor and prove nothing
    expect(clientIp(headers, {})).toBe("unknown");
    expect(clientIp(headers, { TRUST_PROXY: "1" })).toBe("203.0.113.7");
    expect(clientIp(headers, { TRUST_PROXY: "2" })).toBe("6.6.6.6");
    expect(clientIp(h({ "x-real-ip": "203.0.113.8" }), { TRUST_PROXY: "1" })).toBe("203.0.113.8");
    expect(clientIp(h({ "x-forwarded-for": "garbage" }), { TRUST_PROXY: "1" })).toBe("unknown");
  });

  it("reads TRUST_PROXY as a number of proxies", () => {
    expect([trustedProxies({}), trustedProxies({ TRUST_PROXY: "true" }), trustedProxies({ TRUST_PROXY: "3" })]).toEqual([0, 1, 3]);
    expect([trustedProxies({ TRUST_PROXY: "0" }), trustedProxies({ TRUST_PROXY: "no" }), trustedProxies({ TRUST_PROXY: "99" })]).toEqual([0, 0, 0]);
  });
});

describe("limitKey and hashIp", () => {
  it("counts an IPv6 address as its /64 network", () => {
    expect(limitKey("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(limitKey("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
    expect(limitKey("2001:db8::")).toBe("2001:db8:0:0::/64");
    expect(limitKey("::1")).toBe("0:0:0:0::/64");
    expect(hashIp("2001:db8:1:2::1", "s")).toBe(hashIp("2001:db8:1:2:aaaa:bbbb:cccc:dddd", "s"));
    expect(hashIp("2001:db8:1:2::1", "s")).not.toBe(hashIp("2001:db8:1:3::1", "s"));
  });

  it("keeps IPv4 as it is, also when written as IPv6", () => {
    expect(limitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(limitKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(hashIp("::ffff:203.0.113.7", "s")).toBe(hashIp("203.0.113.7", "s"));
    expect(hashIp("203.0.113.7", "s")).not.toBe(hashIp("203.0.113.8", "s"));
    expect(limitKey("unknown")).toBe("unknown");
  });
});

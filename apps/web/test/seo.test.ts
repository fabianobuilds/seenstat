import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { jsonLd, siteVerification, structuredData } from "@/lib/seo";

describe("what search engines read", () => {
  it("lists only the indexed pages in the sitemap and names it in robots.txt", () => {
    const urls = sitemap().map((e) => new URL(e.url).pathname);
    expect(urls).toEqual(["/", "/waitlist"]);
    expect(String(robots().sitemap)).toMatch(/\/sitemap\.xml$/);
  });
  it("describes the app without the operator and escapes the JSON for a script tag", () => {
    const before = process.env.OPERATOR_NAME;
    process.env.OPERATOR_NAME = "Example Operator Ltd";
    const data = structuredData("Free check </script><script>alert(1)</script>");
    if (before === undefined) delete process.env.OPERATOR_NAME;
    else process.env.OPERATOR_NAME = before;
    const text = jsonLd(data);
    expect(text).not.toContain("</script>");
    expect(JSON.parse(text)["@type"]).toBe("SoftwareApplication");
    expect(JSON.stringify(data)).not.toContain("Example Operator");
  });
  it("sets verification tags only from plausible values", () => {
    expect(siteVerification({})).toEqual({});
    expect(siteVerification({ GOOGLE_SITE_VERIFICATION: "abcDEF123_-xyz", BING_SITE_VERIFICATION: "0123456789ABCDEF" })).toEqual({
      google: "abcDEF123_-xyz",
      other: { "msvalidate.01": "0123456789ABCDEF" },
    });
    expect(siteVerification({ GOOGLE_SITE_VERIFICATION: '"><script>' })).toEqual({});
  });
});

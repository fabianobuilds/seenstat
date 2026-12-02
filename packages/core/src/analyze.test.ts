import { describe, expect, it } from "vitest";
import { analyzeAnswer, domainsInText, intervalsOverlap, isPlatform, median, sourcesFrom, termInText, wilson, type AnalyzeRules } from "./analyze";
import { ownRules } from "./domain";

const acme: AnalyzeRules = { hostRules: ownRules("acme.com"), brandTerms: ["acme"] };

describe("domainsInText", () => {
  it("finds URLs and bare domains in the order of the TEXT, not first all URLs and then the rest", () => {
    const text = "1. First Studio (first-studio.com)\n2. Second: https://www.second.io/seo\n3. third.co.uk is good too.";
    expect(domainsInText(text)).toEqual(["first-studio.com", "second.io", "third.co.uk"]);
  });

  it("drops www, lower-cases and counts each domain once (a Markdown link names it twice)", () => {
    expect(domainsInText("[Acme.COM](https://www.acme.com/pricing) and again acme.com")).toEqual(["acme.com"]);
  });

  it("takes any ending after http, but only known endings for bare domains: e.g., Node.js and index.html are not domains", () => {
    expect(domainsInText("e.g. Node.js, index.html, setup.sh, main.py, etc.")).toEqual([]);
    expect(domainsInText("See https://sample.xyz/path and https://shop.example.museum")).toEqual(["sample.xyz", "shop.example.museum"]);
    expect(domainsInText("agency.studio and works.design")).toEqual(["agency.studio", "works.design"]);
  });

  it("does not take an e-mail address for a domain and leaves punctuation behind", () => {
    expect(domainsInText("Write to hello@acme.com.")).toEqual([]);
    expect(domainsInText("Good are (https://a-agency.com), https://b-agency.com. and c-agency.com!")).toEqual(["a-agency.com", "b-agency.com", "c-agency.com"]);
  });

  it("never cuts a domain out of a longer word: firm.company is not firm.com", () => {
    expect(domainsInText("firm.company and firm.chat")).toEqual([]);
  });
});

describe("isPlatform", () => {
  it("recognises platforms behind a subdomain too", () => {
    for (const d of ["google.com", "maps.google.com", "de.linkedin.com", "wikipedia.org", "en.wikipedia.org", "x.com", "schema.org", "chatgpt.com", "g2.com", "capterra.com", "yelp.com", "local.ch"]) {
      expect(isPlatform(d), d).toBe(true);
    }
  });

  it("knows the directories, review portals and media of trades in Switzerland, Germany and Austria", () => {
    for (const d of [
      "daibau.ch", "www.daibau.de", "houzz.de", "provenexpert.com", "my-hammer.de", "myhammer.de", "gelbeseiten.de", "werkenntdenbesten.de",
      "yelp.ch", "tripadvisor.ch", "marktindex.ch", "handwerker.ch", "schreinervergleich.ch", "schreiner.ch", "www.schreiner.ch",
      "firmen.wko.at", "herold.at", "check24.de", "golocal.de", "app.indexbox.io", "holzbranche-aktuell.ch", "srf.ch", "nzz.ch",
    ]) {
      expect(isPlatform(d), d).toBe(true);
    }
    // Also with words for a country after the name: Claude cited stars "auf Cylex" from cylex-swiss.ch twice in a real check.
    for (const d of ["cylex-swiss.ch", "trustpilot-de.com", "local-schweiz.ch"]) expect(isPlatform(d), d).toBe(true);
    // A company whose name only contains such a word stays a provider.
    for (const d of ["holzfux-schreiner.ch", "schreinerei-baertholzer.ch", "daibau-partner-muster.ch", "handwerker-mueller.de", "schreiner.example.de", "local-handwerk.ch", "cylex-holz.ch", "x-swiss.ch"]) {
      expect(isPlatform(d), d).toBe(false);
    }
  });

  it("does not take a provider for a platform just because the name contains one", () => {
    for (const d of ["google-ads-agency.com", "acme.com", "mediumrare.com", "xing-consulting.de", "github-experts.io", "localcoffee.com"]) {
      expect(isPlatform(d), d).toBe(false);
    }
  });
});

describe("termInText", () => {
  it("finds the name as a whole word, any case, with possessive s and across several spaces", () => {
    expect(termInText("The Acme team from Boston", ["acme"])).toBe(true);
    expect(termInText("Acme's approach is different", ["acme"])).toBe(true);
    expect(termInText("Acmes Ansatz ist anders", ["acme"])).toBe(true);
    expect(termInText("look at acme.com", ["acme"])).toBe(true);
    expect(termInText("Blue   Bottle delivers fast", ["blue bottle"])).toBe(true);
  });

  it("finds NOTHING inside a word: elga is not in Helga, opix is not in Opixel", () => {
    expect(termInText("Helga Miller recommends three shops", ["elga"])).toBe(false);
    expect(termInText("The studio Opixel builds websites", ["opix"])).toBe(false);
    expect(termInText("notacme", ["acme"])).toBe(false);
  });

  it("survives special characters in the term and ignores empty terms", () => {
    expect(termInText("We recommend C++ Works (Boston).", ["c++ works"])).toBe(true);
    expect(termInText("some text", ["", "   "])).toBe(false);
  });
});

describe("sourcesFrom", () => {
  it("keeps the order, drops duplicates and removes utm parameters and anchors", () => {
    const sources = sourcesFrom([
      { url: "https://www.acme.com/guide?utm_source=openai#part", title: " Acme Guide " },
      { url: "https://acme.com/guide?utm_source=openai", title: null },
      { url: "https://www.acme.com/guide", title: "duplicate" },
      { url: "no host" },
      { url: "https://other.org/list?page=2&utm_medium=x" },
    ]);
    expect(sources).toEqual([
      { url: "https://www.acme.com/guide", domain: "acme.com", title: "Acme Guide" },
      { url: "https://acme.com/guide", domain: "acme.com", title: null },
      { url: "https://other.org/list?page=2", domain: "other.org", title: null },
    ]);
  });

  it("takes the title and the number a repeat of the same URL brings, and drops a title that only repeats the domain", () => {
    const sources = sourcesFrom([
      { url: "https://acme.com/a", title: null },
      { url: "https://acme.com/a?utm_source=x", title: "Acme A", index: 3 },
      { url: "https://www.talmatter-tannenholzmoebel.ch/", title: "talmatter-tannenholzmoebel.ch" },
      { url: "https://beta.com/b", title: "https://beta.com/b", index: 0 },
    ]);
    expect(sources).toEqual([
      { url: "https://acme.com/a", domain: "acme.com", title: "Acme A", index: 3 },
      { url: "https://www.talmatter-tannenholzmoebel.ch/", domain: "talmatter-tannenholzmoebel.ch", title: null },
      { url: "https://beta.com/b", domain: "beta.com", title: null },
    ]);
  });

  it("keeps every source: footnote numbers can point far down the list", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ url: `https://source-${i}.com/`, index: i + 1 }));
    const sources = sourcesFrom(many);
    expect(sources).toHaveLength(60);
    expect(sources[59]).toMatchObject({ domain: "source-59.com", index: 60 });
  });
});

describe("analyzeAnswer", () => {
  it("mentioned AND cited with position: own domain as third provider, platforms do not count", () => {
    const text = "According to google.com and de.linkedin.com:\n1. Alpha (alpha-tools.com)\n2. Beta https://beta.digital\n3. Acme (https://acme.com)\n4. gamma.io";
    const sources = sourcesFrom([{ url: "https://alpha-tools.com/" }, { url: "https://www.acme.com/pricing" }]);
    const a = analyzeAnswer(text, sources, acme);
    expect(a).toEqual({ mentioned: true, cited: true, position: 3, providerDomains: ["alpha-tools.com", "beta.digital", "acme.com", "gamma.io"] });
  });

  it("only cited: read, but not recommended. That must NEVER count as a mention", () => {
    const a = analyzeAnswer("Worth a look are alpha-tools.com and beta.digital.", sourcesFrom([{ url: "https://acme.com/blog/geo" }]), acme);
    expect(a).toMatchObject({ mentioned: false, cited: true, position: null });
  });

  it("mentioned by name only, without domain: mentioned yes, position null", () => {
    const a = analyzeAnswer("The team at Acme is often recommended, as is alpha-tools.com.", [], acme);
    expect(a).toMatchObject({ mentioned: true, cited: false, position: null });
  });

  it("a subdomain is own: docs.acme.com counts, notacme.com and acme-blog.net do not", () => {
    expect(analyzeAnswer("See docs.acme.com", [], acme)).toMatchObject({ mentioned: true, position: 1 });
    const a = analyzeAnswer("Tip: acme-wines.example.com and alpha-tools.com", sourcesFrom([{ url: "https://notacme.com/" }]), { hostRules: ownRules("acme.com"), brandTerms: [] });
    expect(a.position).toBeNull();
    expect(a.cited).toBe(false);
    expect(a.mentioned).toBe(false);
  });

  it("neither mentioned nor cited", () => {
    expect(analyzeAnswer("alpha-tools.com, beta.digital", sourcesFrom([{ url: "https://alpha-tools.com" }]), acme)).toMatchObject({ mentioned: false, cited: false, position: null });
  });

  it("an own entry after place 20 is kept despite the cut, with its real position", () => {
    const others = Array.from({ length: 24 }, (_, i) => `provider-${i + 1}.com`).join(", ");
    const a = analyzeAnswer(`${others}, acme.com`, [], acme);
    expect(a.position).toBe(25);
    expect(a.providerDomains).toHaveLength(21);
    expect(a.providerDomains.at(-1)).toBe("acme.com");
  });

  it("empty text does not throw", () => {
    expect(analyzeAnswer("", [], acme)).toEqual({ mentioned: false, cited: false, position: null, providerDomains: [] });
  });
});

describe("wilson, intervalsOverlap, median", () => {
  it("14 of 268 is 5.2 %, interval 3.1 to 8.6 %", () => {
    const [low, high] = wilson(14, 268);
    expect(Math.round(low * 1000) / 10).toBe(3.1);
    expect(Math.round(high * 1000) / 10).toBe(8.6);
  });

  it("stays within bounds with 0 hits, all hits and no answers", () => {
    expect(wilson(0, 27)[0]).toBe(0);
    expect(wilson(0, 27)[1]).toBeGreaterThan(0.1);
    expect(wilson(27, 27)[1]).toBe(1);
    expect(wilson(3, 0)).toEqual([0, 0]);
    expect(wilson(Number.NaN, 10)).toEqual([0, 0]);
  });

  it("overlapping intervals mean: difference not established", () => {
    expect(intervalsOverlap(wilson(4, 27), wilson(2, 27))).toBe(true);
    expect(intervalsOverlap(wilson(1, 200), wilson(60, 200))).toBe(false);
  });

  it("upper median, null for an empty list", () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([10, 2])).toBe(10);
    expect(median([4, 1, 9])).toBe(4);
  });
});

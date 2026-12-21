import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import { cleanSponsors, sponsorConfig } from "../src/worker";
import bundled from "../src/sponsors.json";

const ok = { name: "Acme", tagline: "Fresh every day", logo: "/sponsors/acme.png", link: "https://acme.example/" };
const house = { name: "ResultsIQ", tagline: "Every quarterly result, scored", logo: "/sponsors/resultsiq.svg", link: "https://resultsiq.in/" };

describe("sponsor config", () => {
  it("keeps a valid brand and fills the default line", () => {
    const [s] = cleanSponsors([ok]);
    expect(s.short).toBe("This game is sponsored by Acme");
    expect(s.line).toBe("This game is sponsored by Acme");
  });
  it("skips entries with no logo, no tagline, an over-long tagline or a non-https link", () => {
    expect(cleanSponsors([{ ...ok, logo: "" }])).toHaveLength(0);
    expect(cleanSponsors([{ ...ok, tagline: "" }])).toHaveLength(0);
    expect(cleanSponsors([{ ...ok, tagline: "x".repeat(61) }])).toHaveLength(0);
    expect(cleanSponsors([{ ...ok, link: "http://acme.example/" }])).toHaveLength(0);
    expect(cleanSponsors([{ ...ok, logo: "javascript:alert(1)" }])).toHaveLength(0);
  });
  it("uses at most 9 paid brands", () => {
    expect(cleanSponsors(Array.from({ length: 14 }, (_, i) => ({ ...ok, name: `B${i}` })))).toHaveLength(9);
  });
  it("ResultsIQ always holds one of the 10 slots and rotates with the signed brands", () => {
    const none = sponsorConfig({ house, brands: [] });
    expect(none.list.map((s) => s.name)).toEqual(["ResultsIQ"]);
    expect(none.open).toBe(9);
    const two = sponsorConfig({ house, brands: [ok, { ...ok, name: "Bolt" }] });
    expect(two.list.map((s) => s.name)).toEqual(["ResultsIQ", "Acme", "Bolt"]);
    expect(two.open).toBe(7);
    const full = sponsorConfig({ house, brands: Array.from({ length: 12 }, (_, i) => ({ ...ok, name: `B${i}` })) });
    expect(full.list).toHaveLength(10);
    expect(full.open).toBe(0);
  });
  it("keeps a short details line and drops one over 120 characters", () => {
    expect(cleanSponsors([{ ...ok, details: "Free delivery on your first order" }])[0].details).toBe("Free delivery on your first order");
    expect(cleanSponsors([{ ...ok, details: "x".repeat(121) }])[0].details).toBe("");
  });
  it("shows the contact email only when it is a real address", () => {
    expect(sponsorConfig({ house, contactEmail: "REPLACE_WITH_SPONSOR_EMAIL" }).email).toBeNull();
    expect(sponsorConfig({ house, contactEmail: "ads@example.com" }).email).toBe("ads@example.com");
  });
  it("bundled sponsors are valid and their logo files exist and are under 100 KB", () => {
    const cfg = sponsorConfig(bundled);
    expect(cfg.list.length).toBeGreaterThan(0);
    expect(cfg.brands).toBe(bundled.brands.length);
    for (const s of cfg.list) {
      if (!s.logo.startsWith("/")) continue;
      const f = `public${s.logo}`;
      expect(existsSync(f)).toBe(true);
      expect(statSync(f).size).toBeLessThan(100 * 1024);
    }
  });
});

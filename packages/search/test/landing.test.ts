import { describe, expect, it } from "vitest";
import { landingPage, LANDING_PAGES, ROLE_FAMILIES, TOP_CITIES } from "../src/index.js";

describe("landing pages", () => {
  it("builds one plain, one remote and one page per city for every role family", () => {
    expect(LANDING_PAGES).toHaveLength(ROLE_FAMILIES.length * (2 + TOP_CITIES.length));
    expect(new Set(LANDING_PAGES.map((p) => p.slug)).size).toBe(LANDING_PAGES.length);
    for (const p of LANDING_PAGES) expect(p.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("looks pages up by slug, with title-only phrase queries", () => {
    expect(landingPage("remote-data-engineer-jobs")).toMatchObject({
      heading: "Remote data engineer jobs",
      remote: true,
      city: null,
      params: { q: '"data engineer"', remote: ["remote"], titleOnly: true, sort: "newest" },
    });
    expect(landingPage("product-designer-jobs-in-new-york")).toMatchObject({
      heading: "Product designer jobs in New York",
      params: { l: "New York" },
    });
    expect(landingPage("nope")).toBeUndefined();
  });

  it("quotes every alternative so words must be adjacent", () => {
    for (const f of ROLE_FAMILIES)
      for (const part of f.query.split(" or ")) expect(part).toMatch(/^"[^"]+"$/);
  });
});

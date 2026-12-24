import { describe, expect, it } from "vitest";
import {
  annualize,
  unwrapListWrappers,
  formatPosted,
  formatSalary,
  parseSearchParams,
  sanitizeDescription,
  slugify,
  toQueryString,
} from "../src/index.js";

describe("parseSearchParams", () => {
  it("parses and normalizes every field", () => {
    const p = parseSearchParams(
      new URLSearchParams(
        "q=  react   engineer &l=NYC&remote=remote,bogus&remote=hybrid&seniority=senior&salary=150000&paid=1&posted=7&visa=1&company=acme.com&sort=newest&page=2&category=healthcare,nope&industry=retail&hourly=1&untracked=1",
      ),
    );
    expect(p).toEqual({
      q: "react engineer",
      l: "NYC",
      remote: ["remote", "hybrid"],
      seniority: ["senior"],
      category: ["healthcare"],
      industry: ["retail"],
      hourly: true,
      salary: 150000,
      paid: true,
      posted: "7",
      visa: true,
      company: "acme.com",
      untracked: true,
      sort: "newest",
      page: 2,
    });
  });
  it("reads skills and the exact flag, and writes them back", () => {
    const p = parseSearchParams(
      new URLSearchParams("q=a&skills=Python,%20Go%20&skills=python,,kubernetes&exact=1"),
    );
    expect(p.skills).toEqual(["python", "go", "kubernetes"]);
    expect(p.exact).toBe(true);
    expect(toQueryString(p)).toBe("?q=a&skills=python%2Cgo%2Ckubernetes&exact=1");
    const none = parseSearchParams({ skills: ",", exact: "no" });
    expect(none.skills).toBeUndefined();
    expect(none.exact).toBeUndefined();
    expect(parseSearchParams({ skills: "a,b,c,d,e,f,g,h,i,j,k,l" }).skills).toHaveLength(10);
  });
  it("drops invalid values instead of failing", () => {
    expect(
      parseSearchParams({
        salary: "lots",
        posted: "9",
        sort: "random",
        page: "-1",
        q: ["first", "second"],
      }),
    ).toEqual({
      q: "first",
      l: "",
      remote: [],
      seniority: [],
      category: [],
      industry: [],
      hourly: false,
      salary: undefined,
      paid: false,
      posted: undefined,
      visa: false,
      company: "",
      untracked: false,
      sort: undefined,
      page: undefined,
    });
    expect(parseSearchParams({ q: undefined }).q).toBe("");
  });
  it("round-trips through the query string, omitting defaults", () => {
    const p = parseSearchParams({
      q: "go",
      remote: "remote",
      paid: "on",
      visa: "on",
      sort: "relevance",
      page: "1",
    });
    expect(toQueryString(p)).toBe("?q=go&remote=remote&paid=1&visa=1");
    expect(toQueryString({})).toBe("");
    expect(
      toQueryString({
        l: "SF",
        seniority: ["staff"],
        salary: 1,
        posted: "1",
        company: "a.com",
        sort: "salary",
        page: 3,
      }),
    ).toBe("?l=SF&seniority=staff&salary=1&posted=1&company=a.com&sort=salary&page=3");
  });
});

describe("format", () => {
  it("formats salary ranges", () => {
    expect(formatSalary(140000, 180000, "USD", "year")).toBe("$140K – $180K a year");
    expect(formatSalary(211400, 290600, "USD", "year")).toBe("$211K – $291K a year");
    expect(formatSalary(58500, 68000, "CAD", "year")).toBe("CA$58.5K – CA$68K a year");
    expect(formatSalary(25, 32.5, "USD", "hour")).toBe("$25 – $32.50 an hour");
    expect(formatSalary(150000, 150000, "EUR", "year")).toBe("€150K a year");
    expect(formatSalary(5000, 6000, "SEK", "month")).toBe("SEK 5K – SEK 6K a month");
    expect(formatSalary(1, 2, "USD", "fortnight")).toBe("$1 – $2 per fortnight");
    expect(formatSalary(null, null, null, null)).toBeNull();
  });
  it("annualizes", () => {
    expect(annualize(50, "hour")).toBe(104000);
    expect(annualize(100, "year")).toBe(100);
    expect(annualize(10, "other")).toBe(10);
  });
  it("formats posted dates", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
    expect([0, 1, 5, 20, 90].map((d) => formatPosted(ago(d), now))).toEqual([
      "Posted today",
      "Posted yesterday",
      "Posted 5 days ago",
      "Posted 2 weeks ago",
      "Posted 3 months ago",
    ]);
    expect(formatPosted(null)).toBeNull();
  });
  it("slugifies titles", () => {
    expect(slugify("Senior Engineer, Payments (Remote)")).toBe("senior-engineer-payments-remote");
    expect(slugify("Développeur C++")).toBe("developpeur-c");
    expect(slugify("!!!")).toBe("job");
    expect(slugify("a".repeat(100))).toHaveLength(80);
  });
});

describe("sanitizeDescription", () => {
  it("keeps structure and safe links, strips scripts, styles and handlers", () => {
    const dirty = `<div class="x" style="color:red"><h1>About</h1><p onclick="steal()">Hi <a href="https://acme.com" onmouseover="x()">site</a> <a href="javascript:alert(1)">bad</a></p><script>alert(1)</script><iframe src="https://evil"></iframe><p> </p><ul><li>One</li></ul></div>`;
    const clean = sanitizeDescription(dirty);
    expect(clean).toBe(
      '<div><h3>About</h3><p>Hi <a href="https://acme.com" rel="nofollow noopener noreferrer" target="_blank">site</a> <a rel="nofollow noopener noreferrer" target="_blank">bad</a></p><ul><li>One</li></ul></div>',
    );
  });
});

describe("list wrappers", () => {
  it("unwraps divs between a list and its items, as some feeds send", () => {
    expect(sanitizeDescription("<ul><div><div><li>One</li></div><li>Two</li></div></ul>")).toBe(
      "<ul><li>One</li><li>Two</li></ul>",
    );
    expect(unwrapListWrappers("<ol><p><li>a</li></p></ol><div>kept</div>")).toBe(
      "<ol><li>a</li></ol><div>kept</div>",
    );
  });
});

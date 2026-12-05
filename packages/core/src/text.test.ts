import { describe, expect, it } from "vitest";
import { jobFingerprint } from "./fingerprint.js";
import { decodeEntities, htmlToText, normalizeTitle } from "./text.js";

describe("decodeEntities", () => {
  it("decodes named, decimal and hex entities", () => {
    expect(decodeEntities("&lt;p&gt;A &amp; B &#8211; &#x2014; &copy;")).toBe(
      "<p>A & B – — &copy;",
    );
  });
});

describe("htmlToText", () => {
  it("strips tags, scripts and collapses whitespace", () => {
    const html =
      "<div><p>Hello&nbsp; <b>world</b></p><script>x()</script><ul><li>One</li><li>Two</li></ul></div>";
    expect(htmlToText(html)).toBe("Hello world\nOne\nTwo");
  });
  it("handles Greenhouse's double-encoded content after one decode", () => {
    expect(htmlToText(decodeEntities("&lt;p&gt;Pay: $1&lt;/p&gt;"))).toBe("Pay: $1");
  });
});

describe("normalizeTitle", () => {
  it.each([
    ["Sr. Software Engineer, Backend", "senior software engineer backend"],
    ["  Jr Designer ", "junior designer"],
    ["SWE (Platform)", "software engineer platform"],
    ["Développeur C++ / C#", "developpeur c++ c#"],
    ["ソフトウェアエンジニア（バックエンド）", "ソフトウェアエンジニア バックエンド"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeTitle(input)).toBe(expected);
  });
});

describe("jobFingerprint", () => {
  it("is stable across cosmetic differences", () => {
    const a = jobFingerprint("www.Ramp.com", "Sr. Software Engineer", "New York,  NY");
    const b = jobFingerprint("ramp.com", "Senior Software Engineer", "new york, ny");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it("differs by location", () => {
    expect(jobFingerprint("ramp.com", "Engineer", "NYC")).not.toBe(
      jobFingerprint("ramp.com", "Engineer", null),
    );
  });
});

import { describe, expect, it } from "vitest";
import { parseInterval, parseSalaryText, plausibleSalary } from "./salary.js";

describe("parseSalaryText", () => {
  it.each([
    [
      "The United States base range for this position is $87,069-$124,385 plus equity.",
      87069,
      124385,
      "USD",
      "year",
    ],
    ["$211.4K – $290.6K • Offers Equity", 211400, 290600, "USD", "year"],
    ["Pay: $120-150K", 120000, 150000, "USD", "year"],
    ["£50k to £60k per year", 50000, 60000, "GBP", "year"],
    ["Compensation: 120,000 - 150,000 USD", 120000, 150000, "USD", "year"],
    [
      "The base salary range is 184,000 USD - 356,500 USD for Level 4.",
      184000,
      356500,
      "USD",
      "year",
    ],
    ["Pay: USD 90,000 - USD 110,000", 90000, 110000, "USD", "year"],
    ["CAD 58,000 - 68,000", 58000, 68000, "CAD", "year"],
    ["Hourly rate: $25 - $32 per hour", 25, 32, "USD", "hour"],
    ["€65.000 – €80.000", 65000, 80000, "EUR", "year"],
    ["Salary CA$90,000 - $110,000", 90000, 110000, "CAD", "year"],
  ] as const)("parses %s", (text, min, max, currency, period) => {
    expect(parseSalaryText(text)).toEqual({ min, max, currency, period, origin: "text" });
  });

  it.each([
    "3-5 years of experience",
    "We offer a $5 - $10 lunch stipend",
    "No salary listed here",
    "$10,000 - $900,000", // implausible spread
  ])("returns null for %s", (text) => {
    expect(parseSalaryText(text)).toBeNull();
  });

  it("swaps a reversed range", () => {
    expect(parseSalaryText("$150,000 - $120,000")).toMatchObject({ min: 120000, max: 150000 });
  });
});

describe("parseInterval", () => {
  it.each([
    ["1 YEAR", "year"],
    ["per-year-salary", "year"],
    ["per-hour-wage", "hour"],
    ["1 MONTH", "month"],
    [null, "year"],
  ] as const)("%s -> %s", (raw, period) => {
    expect(parseInterval(raw)).toBe(period);
  });
});

describe("parseSalaryText currency prefixes", () => {
  it("reads A$ as AUD", () => {
    expect(parseSalaryText("A$120,000 - $140,000")).toMatchObject({ currency: "AUD" });
  });
});

describe("plausibleSalary", () => {
  it.each([
    [{ min: 0.01, max: 0.01, currency: "USD", period: "year", origin: "structured" }, false],
    [{ min: 100, max: 50, currency: "USD", period: "hour", origin: "structured" }, false],
    [{ min: Number.NaN, max: 1, currency: "USD", period: "year", origin: "structured" }, false],
    [{ min: 120000, max: 150000, currency: "USD", period: "year", origin: "structured" }, true],
    [{ min: 25, max: 30, currency: "USD", period: "hour", origin: "structured" }, true],
  ] as const)("%o -> %s", (s, ok) => {
    expect(plausibleSalary({ ...s }) !== null).toBe(ok);
  });
});

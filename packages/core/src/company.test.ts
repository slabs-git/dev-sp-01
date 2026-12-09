import { describe, expect, it } from "vitest";
import {
  companyContextLine,
  companySizeLabel,
  companyStageLabel,
  formatLastRound,
  formatUsdMillions,
  parseCompanyProfilesCsv,
  shortCompanySize,
} from "./company.js";

const HEADER = "domain,size,stage,last_round_usd_m,last_round_month,source_url,checked_on";

describe("company profiles", () => {
  it("parses rows, treating blanks as unknown", () => {
    expect(
      parseCompanyProfilesCsv(
        `${HEADER}\nwww.Acme.com,201-500,series_b,40,2025-03,https://acme.com/news,2026-12-09\nbeta.io,,,,,,2026-12-09\n`,
      ),
    ).toEqual([
      {
        domain: "acme.com",
        sizeBand: "201-500",
        stage: "series_b",
        lastRoundUsdM: 40,
        lastRoundOn: "2025-03-01",
        sourceUrl: "https://acme.com/news",
        checkedOn: "2026-12-09",
      },
      {
        domain: "beta.io",
        sizeBand: null,
        stage: null,
        lastRoundUsdM: null,
        lastRoundOn: null,
        sourceUrl: null,
        checkedOn: "2026-12-09",
      },
    ]);
  });

  it("rejects typos rather than showing a wrong label", () => {
    expect(() => parseCompanyProfilesCsv("domain,size\n")).toThrow("header");
    expect(() => parseCompanyProfilesCsv(`${HEADER}\na.com,200-500,,,,,2026-12-09`)).toThrow(
      "size",
    );
    expect(() => parseCompanyProfilesCsv(`${HEADER}\na.com,,series_z,,,,2026-12-09`)).toThrow(
      "stage",
    );
    expect(() => parseCompanyProfilesCsv(`${HEADER}\na.com,,,40,,,2026-12-09`)).toThrow("month");
    expect(() => parseCompanyProfilesCsv(`${HEADER}\na.com,,,40,2025-03,,2026-12-09`)).toThrow(
      "source",
    );
    expect(() => parseCompanyProfilesCsv(`${HEADER}\na.com,,,,,,`)).toThrow("checked_on");
  });

  it("formats amounts, sizes and stages", () => {
    expect(formatUsdMillions(750)).toBe("$750M");
    expect(formatUsdMillions(1200)).toBe("$1.2B");
    expect(formatUsdMillions(65000)).toBe("$65B");
    expect(formatLastRound(500, "2026-02-01")).toBe("$500M, Feb 2026");
    expect(formatLastRound(null, "2026-02-01")).toBeNull();
    expect(shortCompanySize("1001-5000")).toBe("1K–5K people");
    expect(shortCompanySize("51-200")).toBe("51–200 people");
    expect(shortCompanySize("10001+")).toBe("10K+ people");
    expect(shortCompanySize("bogus")).toBeNull();
    expect(companySizeLabel("501-1000")).toBe("501–1,000 people");
    expect(companyStageLabel("pe_owned")).toBe("Private equity owned");
    expect(companyStageLabel(null)).toBeNull();
    expect(companyContextLine("late", "201-500")).toBe("Late stage · 201–500 people");
    expect(companyContextLine("series_a", null)).toBe("Series A");
    expect(companyContextLine(null, null)).toBeNull();
  });
});

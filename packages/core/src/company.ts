/** Company context shown next to jobs: headcount, funding stage and the latest round. */

export const COMPANY_SIZES = {
  "1-50": "1–50 people",
  "51-200": "51–200 people",
  "201-500": "201–500 people",
  "501-1000": "501–1,000 people",
  "1001-5000": "1,001–5,000 people",
  "5001-10000": "5,001–10,000 people",
  "10001+": "10,000+ people",
} as const;
export type CompanySize = keyof typeof COMPANY_SIZES;

export const COMPANY_STAGES = {
  bootstrapped: "Bootstrapped",
  seed: "Seed",
  series_a: "Series A",
  series_b: "Series B",
  series_c: "Series C",
  late: "Late-stage private",
  public: "Public company",
  pe_owned: "Private equity owned",
  acquired: "Acquired",
} as const;
export type CompanyStage = keyof typeof COMPANY_STAGES;

export interface CompanyProfile {
  domain: string;
  sizeBand: CompanySize | null;
  stage: CompanyStage | null;
  lastRoundUsdM: number | null;
  /** YYYY-MM-01 */
  lastRoundOn: string | null;
  sourceUrl: string | null;
  /** YYYY-MM-DD */
  checkedOn: string;
}

const HEADER = "domain,size,stage,last_round_usd_m,last_round_month,source_url,checked_on";

/**
 * Parse data/seeds/company-profiles.csv. Blank cells mean "unknown"; a bad value throws so a typo
 * can't put a wrong label on the site.
 */
export function parseCompanyProfilesCsv(text: string): CompanyProfile[] {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  if (header !== HEADER) throw new Error(`unexpected company profile header: ${header ?? ""}`);
  return rows.filter(Boolean).map((row) => {
    const [domain = "", size = "", stage = "", round = "", month = "", url = "", checked = ""] = row
      .split(",")
      .map((c) => c.trim());
    const bad = (why: string) => new Error(`bad company profile row (${why}): ${row}`);
    if (!domain) throw bad("domain");
    if (size && !(size in COMPANY_SIZES)) throw bad("size");
    if (stage && !(stage in COMPANY_STAGES)) throw bad("stage");
    if (round && !/^\d+$/.test(round)) throw bad("last_round_usd_m");
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad("last_round_month");
    if (round && !month) throw bad("a round needs its month");
    if (url && !/^https:\/\//.test(url)) throw bad("source_url");
    if (round && !url) throw bad("a round needs a source");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checked)) throw bad("checked_on");
    return {
      domain: domain.toLowerCase().replace(/^www\./, ""),
      sizeBand: (size || null) as CompanySize | null,
      stage: (stage || null) as CompanyStage | null,
      lastRoundUsdM: round ? Number(round) : null,
      lastRoundOn: month ? `${month}-01` : null,
      sourceUrl: url || null,
      checkedOn: checked,
    };
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "$750M", "$1.2B", "$65B". */
export function formatUsdMillions(m: number): string {
  if (m >= 1000) {
    const b = m / 1000;
    return `$${b >= 10 || Number.isInteger(b) ? String(Math.round(b)) : b.toFixed(1)}B`;
  }
  return `$${String(m)}M`;
}

/** "Feb 2026" from "2026-02-01". */
export function formatMonth(isoDate: string): string {
  const [y, m] = isoDate.split("-");
  return `${MONTHS[Number(m) - 1] ?? ""} ${y ?? ""}`.trim();
}

/** "$500M, Feb 2026", or null when there's no round on record. */
export function formatLastRound(usdM: number | null, on: string | null): string | null {
  if (usdM === null || !on) return null;
  return `${formatUsdMillions(usdM)}, ${formatMonth(on)}`;
}

/** Short size for tight spots like job cards: "1K–5K people", "10K+ people". */
export function shortCompanySize(size: string | null): string | null {
  if (!size || !(size in COMPANY_SIZES)) return null;
  const k = (n: string) => (Number(n) >= 1000 ? `${String(Math.round(Number(n) / 1000))}K` : n);
  if (size.endsWith("+")) return `${k(size.slice(0, -1))}+ people`;
  const [lo = "", hi = ""] = size.split("-");
  return `${k(lo)}–${k(hi)} people`;
}

export const companyStageLabel = (stage: string | null): string | null =>
  stage && stage in COMPANY_STAGES ? COMPANY_STAGES[stage as CompanyStage] : null;

export const companySizeLabel = (size: string | null): string | null =>
  size && size in COMPANY_SIZES ? COMPANY_SIZES[size as CompanySize] : null;

/** Shorter stage names for job cards, where space is tight. */
const STAGE_SHORT: Partial<Record<CompanyStage, string>> = {
  late: "Late stage",
  public: "Public",
  pe_owned: "PE-owned",
};

/** The one-line summary on a job card: "Series C · 201–500 people". Null when nothing is known. */
export function companyContextLine(stage: string | null, size: string | null): string | null {
  const shortStage =
    stage && stage in COMPANY_STAGES
      ? (STAGE_SHORT[stage as CompanyStage] ?? COMPANY_STAGES[stage as CompanyStage])
      : null;
  const parts = [shortStage, shortCompanySize(size)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

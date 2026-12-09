/** Display helpers shared by search results and job pages. */

const CURRENCY_SYMBOL: Record<string, string> = {
  USD: "$",
  CAD: "CA$",
  GBP: "£",
  EUR: "€",
  AUD: "A$",
};
const PERIOD_LABEL: Record<string, string> = {
  year: "a year",
  month: "a month",
  week: "a week",
  day: "a day",
  hour: "an hour",
};

function compact(n: number, currency: string): string {
  const sym = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  if (n >= 1000) {
    const k = n / 1000;
    return `${sym}${k >= 100 || Number.isInteger(k) ? Math.round(k) : k.toFixed(1)}K`;
  }
  return `${sym}${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

/** The range and its period separately ("$140K – $180K", "a year"), so they can be styled apart. */
export function formatSalaryParts(
  min: number | null,
  max: number | null,
  currency: string | null,
  period: string | null,
): { range: string; period: string } | null {
  if (min === null || max === null || !currency || !period) return null;
  const range =
    min === max ? compact(min, currency) : `${compact(min, currency)} – ${compact(max, currency)}`;
  return { range, period: PERIOD_LABEL[period] ?? `per ${period}` };
}

/** "$140K – $180K a year", "$25 – $32 an hour", "$150K a year" (single figure). */
export function formatSalary(
  min: number | null,
  max: number | null,
  currency: string | null,
  period: string | null,
): string | null {
  const parts = formatSalaryParts(min, max, currency, period);
  return parts ? `${parts.range} ${parts.period}` : null;
}

/** Annualized figure in the job's own currency, for sorting and the salary filter. */
export function annualize(amount: number, period: string): number {
  const factor: Record<string, number> = { year: 1, month: 12, week: 52, day: 260, hour: 2080 };
  return amount * (factor[period] ?? 1);
}

/** "Posted today", "Posted yesterday", "Posted 5 days ago", "Posted 3 weeks ago", "Posted 4 months ago". */
export function formatPosted(postedAt: Date | null, now = new Date()): string | null {
  if (!postedAt) return null;
  const days = Math.max(0, Math.floor((now.getTime() - postedAt.getTime()) / 86_400_000));
  if (days === 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  if (days < 14) return `Posted ${days} days ago`;
  if (days < 60) return `Posted ${Math.floor(days / 7)} weeks ago`;
  return `Posted ${Math.floor(days / 30)} months ago`;
}

/** URL slug from a title: "Senior Engineer, Payments (Remote)" -> "senior-engineer-payments-remote". */
export function slugify(text: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/, "") || "job"
  );
}

export const REMOTE_LABEL: Record<string, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
  unknown: "",
};
/** Shown only when the listing says so; most don't. */
export const VISA_LABEL: Record<string, string> = {
  yes: "Sponsors visas",
  no: "No visa sponsorship",
  unknown: "",
};
export const SENIORITY_LABEL: Record<string, string> = {
  intern: "Intern",
  entry: "Entry level",
  mid: "Mid level",
  senior: "Senior",
  staff: "Staff",
  principal: "Principal",
  manager: "Manager",
  director: "Director",
  executive: "Executive",
  unknown: "",
};

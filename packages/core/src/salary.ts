import type { Salary, SalaryPeriod } from "./job.js";

const SYMBOLS: Record<string, string> = {
  $: "USD",
  "£": "GBP",
  "€": "EUR",
  "₹": "INR",
  "¥": "JPY",
};
const CODES = [
  "USD",
  "CAD",
  "GBP",
  "EUR",
  "AUD",
  "NZD",
  "CHF",
  "SGD",
  "INR",
  "JPY",
  "SEK",
  "DKK",
  "NOK",
  "PLN",
  "BRL",
  "MXN",
  "ILS",
];

/** Smallest plausible amount per period; filters out "$5 lunch stipend" style matches. */
const FLOOR: Record<SalaryPeriod, number> = {
  year: 10_000,
  month: 800,
  week: 200,
  day: 40,
  hour: 7,
};

const AMOUNT = String.raw`(\d{1,3}(?:[,.]\d{3})+|\d+(?:\.\d+)?)\s*([kK])?`;
const CURRENCY_PREFIX = String.raw`(?:([A-Z]{3})\s*)?([$£€₹¥])?\s*`;
const RANGE_RE = new RegExp(
  CURRENCY_PREFIX +
    AMOUNT +
    // "184,000 USD - 356,500 USD" (Workday boards) puts the code after each amount.
    String.raw`(?:\s*([A-Z]{3}))?\s*(?:-|–|—|to)\s*` +
    CURRENCY_PREFIX +
    AMOUNT +
    String.raw`(?:\s*([A-Z]{3}))?`,
  "g",
);

function toNumber(digits: string, k: string | undefined): number {
  // "87,069" / "87.069" (thousands separator) vs "211.4" (decimal) — a separator followed by exactly 3 digits is thousands.
  const cleaned = /^\d{1,3}([,.]\d{3})+$/.test(digits)
    ? digits.replace(/[,.]/g, "")
    : digits.replace(/,/g, "");
  const n = Number(cleaned);
  return k ? n * 1000 : n;
}

function detectPeriod(context: string): SalaryPeriod {
  const c = context.toLowerCase();
  if (/(per|an|\/)\s*hour|hourly|\/\s*hr\b/.test(c)) return "hour";
  if (/(per|a|\/)\s*day|daily/.test(c)) return "day";
  if (/(per|a|\/)\s*week|weekly/.test(c)) return "week";
  if (/(per|a|\/)\s*month|monthly/.test(c)) return "month";
  return "year";
}

/**
 * Reject placeholder or garbled ranges (MongoDB posts $0.01-$0.01 in Greenhouse's pay field,
 * text can match "$5 - $10 stipend"). Applied to structured and parsed salaries alike.
 */
export function plausibleSalary(s: Salary): Salary | null {
  if (!Number.isFinite(s.min) || !Number.isFinite(s.max)) return null;
  if (s.min < FLOOR[s.period] || s.max < s.min || s.max > s.min * 4) return null;
  return s;
}

/**
 * Find the first salary range in free text, e.g. "base range ... is $87,069-$124,385",
 * "$211.4K – $290.6K", "£50k to £60k per year", "120,000 - 150,000 USD",
 * "184,000 USD - 356,500 USD".
 * Returns null when nothing credible is found: a missing salary beats a wrong one.
 */
export function parseSalaryText(text: string): Salary | null {
  for (const m of text.matchAll(RANGE_RE)) {
    const [whole, code1, sym1, a1, k1, codeMid, code2, sym2, a2, k2, codeAfter] = m;
    if (!a1 || !a2) continue;
    const symbol = sym1 ?? sym2;
    const code = [code1, codeMid, code2, codeAfter].find((c) => c && CODES.includes(c));
    if (!symbol && !code) continue; // bare number ranges ("3-5 years") are not salaries
    let currency = code ?? SYMBOLS[symbol ?? ""] ?? "USD";
    // "CA$" / "C$" style prefixes ahead of the match.
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    if (symbol === "$" && !code) {
      if (/(?:^|[^A-Z])CA?$/.test(before)) currency = "CAD";
      else if (/(?:^|[^A-Z])AU?$/.test(before)) currency = "AUD";
    }

    // A "K" on one end applies to both when the other end is a small number ("$120-150K").
    const k = k1 ?? k2;
    let min = toNumber(a1, k1 ?? (Number(a1) < 1000 ? k : undefined));
    let max = toNumber(a2, k2 ?? (Number(a2) < 1000 ? k : undefined));
    if (min > max) [min, max] = [max, min];
    const context = text.slice(m.index, m.index + whole.length + 40);
    const period = detectPeriod(context);
    const salary = plausibleSalary({ min, max, currency, period, origin: "text" });
    if (salary) return salary;
  }
  return null;
}

/** Map a feed's interval wording ("1 YEAR", "per-year-salary", "HOURLY") to our period. */
export function parseInterval(raw: string | null | undefined): SalaryPeriod {
  return detectPeriod(
    `per ${(raw ?? "").toLowerCase().replace(/[-_]/g, " ").replace(/^1\s+/, "")}`,
  );
}

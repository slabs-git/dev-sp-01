/**
 * Everything Samepath sells, in one place. Change a price here and the pricing page, checkout and
 * the revenue view all follow. Prices are US cents, billed monthly.
 *
 *   Job seekers   Free stays useful on its own; Plus removes the monthly tailoring cap.
 *   Developers    The Developer API plan lifts an MCP / API key from 1k to 100k calls a month.
 *   Employers     Posting and importing roles stays free (listings are what seekers come for).
 *                 Hire adds candidate matching and outreach plus an employer API seat;
 *                 Workforce adds the planning suite: needs, forecasts, budget, analytics.
 *                 Promotions are bought one at a time and refunded if we don't approve them.
 */
export type PlanKey = "plus" | "developer" | "hire" | "workforce";
export type OwnerType = "user" | "company";

/** What a plan unlocks. Pages and actions ask for a feature, never for a plan by name. */
export type Feature =
  "unlimited_tailoring" | "developer_api" | "candidates" | "employer_api" | "planning";

export interface PlanInfo {
  key: PlanKey;
  owner: OwnerType;
  label: string;
  monthlyCents: number;
  /** Free days before the first charge (employers try before they buy). */
  trialDays: number;
  /** One line for the pricing card. */
  blurb: string;
  perks: readonly string[];
  features: readonly Feature[];
}

export const PLANS: Record<PlanKey, PlanInfo> = {
  plus: {
    key: "plus",
    owner: "user",
    label: "Plus",
    monthlyCents: 900,
    trialDays: 0,
    blurb: "For an active search: tailor a resume to every job you apply to.",
    perks: [
      "Unlimited tailored resumes (Free has 5 a month)",
      "Everything in Free: alerts, tracker, profile card, skill growth",
      "Cancel any time from your account",
    ],
    features: ["unlimited_tailoring"],
  },
  developer: {
    key: "developer",
    owner: "user",
    label: "Developer API",
    monthlyCents: 4900,
    trialDays: 0,
    blurb: "Build on Samepath's listings from your own app or AI assistant.",
    perks: [
      "100,000 MCP / API calls a month on every key (Free has 1,000)",
      "Every public job, company and pay tool",
      "Usage shown per key on your account",
    ],
    features: ["developer_api"],
  },
  hire: {
    key: "hire",
    owner: "company",
    label: "Hire",
    monthlyCents: 9900,
    trialDays: 14,
    blurb: "Find people whose skills fit your roles and invite them to apply.",
    perks: [
      "Candidate matches for every live role",
      "Invite, shortlist and track outreach",
      "Employer API seat for your whole team (25,000 calls a month)",
      "Posting and importing roles stays free",
    ],
    features: ["candidates", "employer_api"],
  },
  workforce: {
    key: "workforce",
    owner: "company",
    label: "Workforce",
    monthlyCents: 39900,
    trialDays: 14,
    blurb: "Plan staffing across every team, then hire against vetted needs.",
    perks: [
      "Everything in Hire",
      "Staffing needs that managers confirm and finance funds",
      "Work forecasts, budget lines and hiring analytics",
      "Supply signal: how many Samepath members fit each need",
    ],
    features: ["candidates", "employer_api", "planning"],
  },
};

export const PLAN_KEYS = Object.keys(PLANS) as PlanKey[];

export const isPlanKey = (v: unknown): v is PlanKey =>
  typeof v === "string" && (PLAN_KEYS as string[]).includes(v);

/** The cheapest plan that unlocks a feature, for upgrade prompts. */
export function planFor(feature: Feature): PlanInfo {
  const fits = Object.values(PLANS).filter((p) => p.features.includes(feature));
  fits.sort((a, b) => a.monthlyCents - b.monthlyCents);
  const best = fits[0];
  if (!best) throw new Error(`no plan sells ${feature}`);
  return best;
}

/** A home page promotion, by length in days. */
export const PROMOTION_PRICES: Record<7 | 14 | 30, number> = {
  7: 7900,
  14: 14900,
  30: 24900,
};

export function promotionPrice(days: number): number {
  const price = (PROMOTION_PRICES as Record<number, number | undefined>)[days];
  if (price === undefined) throw new Error(`no promotion price for ${String(days)} days`);
  return price;
}

/** Tailored resumes a member on Free can download per calendar month (UTC). */
export const FREE_TAILORED_PER_MONTH = 5;

/** "$9", "$49", "$149" (whole dollars) or "$9.50". */
export function money(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars)
    ? `$${dollars.toLocaleString("en-US")}`
    : `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

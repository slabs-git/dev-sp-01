/**
 * Who can call what, and how much. This is the one place to change when pricing changes:
 * tools are grouped by access level, and each plan grants levels and a monthly call quota.
 *
 *   anonymous  no key: public job data only, a small hourly allowance per IP (a free taste)
 *   free       a personal key: public tools plus the caller's own saved jobs
 *   developer  a paid key for building on Samepath data: same tools, far higher quota
 *   employer   a paid key for a company seat: adds the employer tools (listings, insights,
 *              candidate matches) for companies the key's owner is a member of
 */
export type Access = "public" | "member" | "employer";
export type Plan = "anonymous" | "free" | "developer" | "employer";

export interface PlanRules {
  label: string;
  access: readonly Access[];
  /** Calls per calendar month (UTC). Anonymous callers are limited per hour instead. */
  monthlyQuota: number;
}

export const PLANS: Record<Plan, PlanRules> = {
  anonymous: { label: "No key", access: ["public"], monthlyQuota: 0 },
  free: { label: "Free", access: ["public", "member"], monthlyQuota: 1_000 },
  developer: { label: "Developer", access: ["public", "member"], monthlyQuota: 100_000 },
  employer: { label: "Employer", access: ["public", "member", "employer"], monthlyQuota: 25_000 },
};

/** Calls an IP may make per hour without a key. */
export const ANONYMOUS_HOURLY = 60;

export const canUse = (plan: Plan, access: Access) => PLANS[plan].access.includes(access);

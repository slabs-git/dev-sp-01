import { z } from "zod";

export const RemoteType = z.enum(["remote", "hybrid", "onsite", "unknown"]);
export type RemoteType = z.infer<typeof RemoteType>;

export const Seniority = z.enum([
  "intern",
  "entry",
  "mid",
  "senior",
  "staff",
  "principal",
  "manager",
  "director",
  "executive",
  "unknown",
]);
export type Seniority = z.infer<typeof Seniority>;

export const EmploymentType = z.enum([
  "full_time",
  "part_time",
  "contract",
  "internship",
  "temporary",
  "unknown",
]);
export type EmploymentType = z.infer<typeof EmploymentType>;

export const SalaryPeriod = z.enum(["year", "month", "week", "day", "hour"]);
export type SalaryPeriod = z.infer<typeof SalaryPeriod>;

export const Salary = z
  .object({
    min: z.number().positive(),
    max: z.number().positive(),
    currency: z.string().length(3),
    period: SalaryPeriod,
    /** Where the figure came from: the feed's structured field, or parsed from the description. */
    origin: z.enum(["structured", "text"]),
  })
  .refine((s) => s.max >= s.min, { error: "salary max must be >= min" });
export type Salary = z.infer<typeof Salary>;

export const AtsType = z.enum([
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "workable",
  "recruitee",
  "workday",
]);
export type AtsType = z.infer<typeof AtsType>;

/** A job after an adapter's normalize(): source-independent, ready to upsert into `jobs`. */
export const NormalizedJob = z.object({
  externalId: z.string().min(1),
  title: z.string().min(1),
  normalizedTitle: z.string().min(1),
  descriptionHtml: z.string(),
  location: z.string().nullable(),
  remoteType: RemoteType,
  salary: Salary.nullable(),
  seniority: Seniority,
  employmentType: EmploymentType,
  applyUrl: z.url(),
  postedAt: z.date().nullable(),
});
export type NormalizedJob = z.infer<typeof NormalizedJob>;

/** A company we import from, identified by its ATS board slug. */
export interface CompanySeed {
  name: string;
  domain: string;
  ats: AtsType;
  slug: string;
  /** Industry key (Industry in ./category.ts); left out when unknown. */
  industry?: string;
}

/** Whether a listing says it sponsors work visas; "unknown" when it doesn't say. */
export const VisaSponsorship = z.enum(["yes", "no", "unknown"]);
export type VisaSponsorship = z.infer<typeof VisaSponsorship>;

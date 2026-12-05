import {
  detectEmploymentType,
  detectRemoteType,
  detectSeniority,
  normalizeTitle,
  NormalizedJob,
  parseInterval,
  parseSalaryText,
  plausibleSalary,
  type Salary,
} from "@samepath/core";
import { z } from "zod";
import type { SourceAdapter } from "../adapter.js";

const Component = z.object({
  compensationType: z.string(),
  interval: z.string().nullish(),
  currencyCode: z.string().nullish(),
  minValue: z.number().nullish(),
  maxValue: z.number().nullish(),
});
export const AshbyJob = z.object({
  id: z.string(),
  title: z.string(),
  jobUrl: z.string(),
  applyUrl: z.string().nullish(),
  publishedAt: z.string().nullish(),
  employmentType: z.string().nullish(),
  location: z.string().nullish(),
  secondaryLocations: z.array(z.object({ location: z.string() })).default([]),
  isRemote: z.boolean().nullish(),
  workplaceType: z.string().nullish(),
  isListed: z.boolean().default(true),
  descriptionHtml: z.string().default(""),
  descriptionPlain: z.string().default(""),
  compensation: z.object({ summaryComponents: z.array(Component).default([]) }).nullish(),
});
export type AshbyJob = z.infer<typeof AshbyJob>;
const Board = z.object({ jobs: z.array(AshbyJob) });

function salaryOf(job: AshbyJob): Salary | null {
  const c = job.compensation?.summaryComponents.find((x) => x.compensationType === "Salary");
  const structured =
    c?.minValue != null &&
    c.maxValue != null &&
    c.currencyCode &&
    plausibleSalary({
      min: c.minValue,
      max: c.maxValue,
      currency: c.currencyCode.toUpperCase(),
      period: parseInterval(c.interval),
      origin: "structured",
    });
  if (structured) return structured;
  return parseSalaryText(job.descriptionPlain);
}

export const ashby: SourceAdapter<AshbyJob> = {
  ats: "ashby",
  async fetch(company, http) {
    const body = await http.getJson(
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(company.slug)}?includeCompensation=true`,
    );
    return body === null ? null : Board.parse(body).jobs.filter((j) => j.isListed);
  },
  normalize(job) {
    const location =
      [job.location, ...job.secondaryLocations.map((l) => l.location)].filter(Boolean).join("; ") ||
      null;
    const workplace = job.workplaceType ?? (job.isRemote ? "remote" : null);
    return NormalizedJob.parse({
      externalId: job.id,
      title: job.title.trim(),
      normalizedTitle: normalizeTitle(job.title),
      descriptionHtml: job.descriptionHtml,
      location,
      remoteType: detectRemoteType(workplace, location),
      salary: salaryOf(job),
      seniority: detectSeniority(job.title),
      employmentType: detectEmploymentType(job.employmentType),
      applyUrl: job.applyUrl ?? job.jobUrl,
      postedAt: job.publishedAt ? new Date(job.publishedAt) : null,
    });
  },
};

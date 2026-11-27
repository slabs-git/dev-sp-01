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

export const LeverJob = z.object({
  id: z.string(),
  text: z.string(),
  hostedUrl: z.string(),
  applyUrl: z.string().nullish(),
  createdAt: z.number().nullish(),
  workplaceType: z.string().nullish(),
  description: z.string().default(""),
  descriptionPlain: z.string().default(""),
  additional: z.string().default(""),
  additionalPlain: z.string().default(""),
  lists: z.array(z.object({ text: z.string(), content: z.string() })).default([]),
  categories: z
    .object({
      location: z.string().nullish(),
      commitment: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
    })
    .default({}),
  salaryRange: z
    .object({
      min: z.number(),
      max: z.number(),
      currency: z.string(),
      interval: z.string().nullish(),
    })
    .nullish(),
});
export type LeverJob = z.infer<typeof LeverJob>;

function salaryOf(job: LeverJob): Salary | null {
  const r = job.salaryRange;
  const structured =
    r &&
    plausibleSalary({
      min: r.min,
      max: r.max,
      currency: r.currency.toUpperCase(),
      period: parseInterval(r.interval),
      origin: "structured",
    });
  if (structured) return structured;
  // Most Lever boards put pay only in the closing "additional" section.
  return parseSalaryText(`${job.additionalPlain}\n${job.descriptionPlain}`);
}

export const lever: SourceAdapter<LeverJob> = {
  ats: "lever",
  async fetch(company, http) {
    const body = await http.getJson(
      `https://api.lever.co/v0/postings/${encodeURIComponent(company.slug)}?mode=json`,
    );
    return body === null ? null : z.array(LeverJob).parse(body);
  },
  normalize(job) {
    const listsHtml = job.lists.map((l) => `<h3>${l.text}</h3><ul>${l.content}</ul>`).join("");
    const locations = job.categories.allLocations?.length
      ? job.categories.allLocations
      : [job.categories.location];
    const location = locations.filter(Boolean).join("; ") || null;
    return NormalizedJob.parse({
      externalId: job.id,
      title: job.text.trim(),
      normalizedTitle: normalizeTitle(job.text),
      descriptionHtml: job.description + listsHtml + job.additional,
      location,
      remoteType: detectRemoteType(job.workplaceType, location),
      salary: salaryOf(job),
      seniority: detectSeniority(job.text),
      employmentType: detectEmploymentType(job.categories.commitment),
      applyUrl: job.applyUrl ?? job.hostedUrl,
      postedAt: job.createdAt ? new Date(job.createdAt) : null,
    });
  },
};

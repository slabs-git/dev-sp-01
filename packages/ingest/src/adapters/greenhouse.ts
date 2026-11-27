import {
  decodeEntities,
  detectEmploymentType,
  detectRemoteType,
  detectSeniority,
  htmlToText,
  normalizeTitle,
  NormalizedJob,
  parseSalaryText,
  plausibleSalary,
  type Salary,
} from "@samepath/core";
import { z } from "zod";
import type { SourceAdapter } from "../adapter.js";

const Metadata = z.object({ name: z.string(), value: z.unknown() });
export const GreenhouseJob = z.object({
  id: z.number(),
  title: z.string(),
  absolute_url: z.string(),
  updated_at: z.string().nullish(),
  first_published: z.string().nullish(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  content: z.string().default(""),
  metadata: z.array(Metadata).nullish(),
  pay_input_ranges: z
    .array(
      z.object({
        min_cents: z.number(),
        max_cents: z.number(),
        currency_type: z.string(),
        title: z.string().nullish(),
      }),
    )
    .nullish(),
});
export type GreenhouseJob = z.infer<typeof GreenhouseJob>;
const Board = z.object({ jobs: z.array(GreenhouseJob) });

function metadataValue(job: GreenhouseJob, name: RegExp): string | null {
  const m = job.metadata?.find((x) => name.test(x.name));
  return typeof m?.value === "string" ? m.value : null;
}

function salaryOf(job: GreenhouseJob, text: string): Salary | null {
  // Prefer a US range when several are listed (we launch US-first), else the first.
  const ranges = job.pay_input_ranges ?? [];
  const range = ranges.find((r) => r.currency_type === "USD") ?? ranges[0];
  const structured =
    range &&
    plausibleSalary({
      min: range.min_cents / 100,
      max: range.max_cents / 100,
      currency: range.currency_type.toUpperCase(),
      period: /hour/i.test(range.title ?? "") ? "hour" : "year",
      origin: "structured",
    });
  return structured || parseSalaryText(text);
}

export const greenhouse: SourceAdapter<GreenhouseJob> = {
  ats: "greenhouse",
  async fetch(company, http) {
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(company.slug)}/jobs?content=true&pay_transparency=true`;
    const body = await http.getJson(url);
    return body === null ? null : Board.parse(body).jobs;
  },
  normalize(job) {
    // Greenhouse HTML-encodes its content field once on top of the HTML itself.
    const html = decodeEntities(job.content);
    const text = htmlToText(html);
    const location = job.location?.name?.trim() || null;
    return NormalizedJob.parse({
      externalId: String(job.id),
      title: job.title.trim(),
      normalizedTitle: normalizeTitle(job.title),
      descriptionHtml: html,
      location,
      remoteType: detectRemoteType(metadataValue(job, /workplace|remote/i), location),
      salary: salaryOf(job, text),
      seniority: detectSeniority(job.title),
      employmentType: detectEmploymentType(metadataValue(job, /employment|job type|commitment/i)),
      applyUrl: job.absolute_url,
      postedAt: job.first_published
        ? new Date(job.first_published)
        : job.updated_at
          ? new Date(job.updated_at)
          : null,
    });
  },
};
